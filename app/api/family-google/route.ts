import { requireParent, requireActor } from '@/lib/household';
import { pool } from '@/lib/db';
import { getGrocerySnapshot } from '@/lib/groceries';
import { cookies } from 'next/headers';
import {
  randomUUID,
  createCipheriv,
  createDecipheriv,
  createHash,
} from 'node:crypto';
import { NextResponse } from 'next/server';
const client_id = process.env.GOOGLE_CLIENT_ID || '',
  client_secret = process.env.GOOGLE_CLIENT_SECRET || '',
  secret = process.env.GOOGLE_TOKEN_KEY || '';
const key = createHash('sha256').update(secret).digest();
async function token(fields: Record<string, string>) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id, client_secret, ...fields }),
  });
  if (!r.ok) throw Error();
  return r.json();
}
async function init() {
  await pool.query(
    'CREATE TABLE IF NOT EXISTS family_google (house int, owner_id text, address text, credential text, sent timestamptz, PRIMARY KEY(house,owner_id))',
  );
}
const json = NextResponse.json.bind(NextResponse);
export async function GET(req: Request) {
  const actor = await requireParent(),
    u = new URL(req.url),
    params = u.searchParams;
  if (!client_id || !client_secret || secret.length < 32)
    return json({ error: 'Google setup required in Vercel. See GOOGLE.md.' });
  const redirect_uri = u.origin + '/api/family-google',
    jar = await cookies(),
    ids = [actor.householdId, actor.userId];
  try {
    await init();
    if (params.has('connect')) {
      const state = randomUUID();
      jar.set('google_state', state + ':' + ids.join(':'), {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        maxAge: 600,
      });
      return NextResponse.redirect(
        'https://accounts.google.com/o/oauth2/v2/auth?' +
          new URLSearchParams({
            client_id,
            redirect_uri,
            state,
            response_type: 'code',
            access_type: 'offline',
            prompt: 'select_account consent',
            scope:
              'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/gmail.send',
          }),
      );
    }
    if (params.has('state')) {
      if (
        jar.get('google_state')?.value !==
        params.get('state') + ':' + ids.join(':')
      )
        throw Error();
      jar.delete('google_state');
      const t = await token({
        code: params.get('code') || '',
        grant_type: 'authorization_code',
        redirect_uri,
      });
      const profile = await (
        await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: 'Bearer ' + t.access_token },
        })
      ).json();
      if (
        !profile.email_verified ||
        !t.refresh_token ||
        !['gmail.send', 'calendar.events'].every((s) =>
          t.scope.split(' ').includes('https://www.googleapis.com/auth/' + s),
        )
      )
        throw Error();
      const iv = crypto.getRandomValues(new Uint8Array(12)),
        c = createCipheriv('aes-256-gcm', key, iv);
      c.setAAD(Buffer.from(ids.join(':')));
      const enc = Buffer.concat([
        iv,
        c.update(t.refresh_token, 'utf8'),
        c.final(),
        c.getAuthTag(),
      ]).toString('base64');
      await pool.query(
        'INSERT INTO family_google(house,owner_id,address,credential) VALUES($1,$2,$3,$4) ON CONFLICT(house,owner_id) DO UPDATE SET address=$3,credential=$4',
        [...ids, profile.email, enc],
      );
      return NextResponse.redirect(u.origin + '/google-accounts');
    }
    const row = (
      await pool.query(
        'SELECT address FROM family_google WHERE house=$1 AND owner_id=$2',
        ids,
      )
    ).rows[0];
    return json({ address: row?.address || null });
  } catch {
    return NextResponse.redirect(u.origin + '/google-accounts?failed=1');
  }
}
export async function POST(req: Request) {
  if (
    req.headers.get('origin') !== new URL(req.url).origin ||
    !req.headers.get('content-type')?.startsWith('application/json') ||
    secret.length < 32
  )
    return json({ error: 'Check Google setup and reload.' }, { status: 403 });
  const actor = await requireActor(),
    body = await req.json();
  try {
    await init();
    const house = actor.householdId;
    const rows = (
      await pool.query(
        'SELECT g.*, m."displayName" FROM family_google g JOIN household_members m ON m."householdId"=g.house AND m."userId"=g.owner_id WHERE g.house=$1 AND m.role=\'parent\'',
        [house],
      )
    ).rows;
    if (body.action === 'parents')
      return json({
        parents: rows.map((r, i) => ({
          id: r.owner_id,
          label:
            actor.role === 'parent'
              ? r.address
              : r.displayName || 'Parent ' + (i + 1),
        })),
      });
    const me = rows.find(
      (r) => r.owner_id === (actor.kind === 'user' ? actor.userId : null),
    );
    const sending = body.action === 'send';
    const row = sending ? me || rows[0] : me;
    if (!row) return json({ error: 'A parent needs to connect Google first.' });
    if (body.action === 'disconnect') {
      await pool.query(
        'DELETE FROM family_google WHERE house=$1 AND owner_id=$2',
        [house, row.owner_id],
      );
      return json({ ok: true });
    }
    const buf = Buffer.from(row.credential, 'base64'),
      d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    d.setAAD(Buffer.from([house, row.owner_id].join(':')));
    d.setAuthTag(buf.subarray(-16));
    const t = await token({
      grant_type: 'refresh_token',
      refresh_token: Buffer.concat([
        d.update(buf.subarray(12, -16)),
        d.final(),
      ]).toString(),
    });
    const headers = {
      Authorization: 'Bearer ' + t.access_token,
      'Content-Type': 'application/json',
    };
    if (sending) {
      const to = rows
        .filter((r) => body.ids.includes(r.owner_id))
        .map((r) => r.address);
      const items = (await getGrocerySnapshot(actor)).items
        .filter((i) => !i.checked)
        .map((i) => [i.quantity, i.unit, i.name].filter(Boolean).join(' '));
      if (!items.length || !to.length)
        return json({ error: 'Select a parent and add groceries first.' });
      if (
        !(
          await pool.query(
            "UPDATE family_google SET sent=now() WHERE house=$1 AND owner_id=$2 AND (sent IS NULL OR sent<now()-interval '1 minute')",
            [house, row.owner_id],
          )
        ).rowCount
      )
        return json({ error: 'Please wait one minute between reminders.' });
      const raw = Buffer.from(
        'To: ' +
          to.join(', ') +
          '\r\nSubject: Groceries to pick up\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nPlease pick up:\r\n' +
          items.join('\r\n'),
      ).toString('base64url');
      const res = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
        { headers, method: 'POST', body: JSON.stringify({ raw }) },
      );
      if (!res.ok) throw Error();
      return json({ ok: true });
    }
    const url =
      'https://www.googleapis.com/calendar/v3/calendars/primary/events';
    const add = body.action === 'add';
    const result = await fetch(
      url +
        (add
          ? ''
          : '?singleEvents=true&orderBy=startTime&maxResults=25&timeMin=' +
            encodeURIComponent(new Date().toISOString())),
      {
        headers,
        method: add ? 'POST' : 'GET',
        body: add
          ? JSON.stringify({
              summary: body.title,
              start: { dateTime: body.start },
              end: { dateTime: body.end },
            })
          : undefined,
      },
    );
    if (!result.ok) throw Error();
    return json({
      events: ((await result.json()).items || []).map((e: any) => ({
        title: e.summary,
        start: e.start.dateTime || e.start.date,
        link: e.htmlLink,
      })),
    });
  } catch {
    return json({
      error: 'Google request failed. Check the connection and try again.',
    });
  }
}
