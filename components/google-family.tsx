'use client';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
const api = '/api/family-google';
async function call(action: string, values: object = {}) {
  try {
    const result = await (
      await fetch(api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...values }),
      })
    ).json();
    if (result.error) toast.error(result.error);
    return result;
  } catch {
    toast.error('Connection unavailable');
    return { error: 'Unavailable' };
  }
}
export function Reminder() {
  const [parents, set] = useState<{ id: string; label: string }[] | null>(null);
  return (
    <section className="rounded-2xl bg-card p-4 border">
      <Button
        variant="outline"
        onClick={async () =>
          set(parents ? null : (await call('parents')).parents || [])
        }
      >
        Email shopping list
      </Button>
      {parents && (
        <form
          className="flex flex-wrap items-center gap-4 mt-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const ids = new FormData(e.currentTarget).getAll('parent');
            if (!ids.length) return toast.error('Choose a parent');
            if ((await call('send', { ids })).ok) {
              toast.success('Shopping list sent');
              set(null);
            }
          }}
        >
          {parents.length ? (
            <>
              <span>Send all unchecked items to</span>
              {parents.map((p) => (
                <label key={p.id} className="py-3">
                  <input type="checkbox" name="parent" value={p.id} /> {p.label}
                </label>
              ))}
              <Button>Send email</Button>
            </>
          ) : (
            <p>Connect a parent account under Google Accounts first.</p>
          )}
        </form>
      )}
    </section>
  );
}
export function GooglePanel() {
  const [mail, show] = useState<any[] | null>(null);
  const [status, set] = useState<{ address?: string; error?: string } | null>(
      null,
    ),
    [events, list] = useState<any[]>([]);
  async function refresh() {
    list((await call('events')).events || []);
  }
  useEffect(() => {
    fetch(api, { cache: 'no-store' })
      .then((r) => r.json())
      .then((r) => {
        set(r);
        if (r.address) refresh();
      })
      .catch(() => set({ error: 'Check Google settings.' }));
    if (location.search.includes('failed'))
      toast.error('Google connection failed. Check permissions.');
  }, []);
  return (
    <section className="border bg-card p-5 rounded-3xl space-y-4">
      <h2 className="text-xl font-bold">Google Calendar & Gmail</h2>
      {!status
        ? 'Checking account…'
        : status.error ||
          (!status.address ? (
            <>
              <p>
                Connect your primary calendar and allow grocery emails from this
                account. The shared display can request shopping emails to
                linked parents. The inbox stays private.
              </p>
              <Button asChild>
                <a href={api + '?connect=1'}>Connect Google</a>
              </Button>
            </>
          ) : (
            <>
              <p>{status.address}</p>
              <p>
                Personal agenda and email · visible to this signed-in parent
                only
              </p>
              <a href={api + '?connect=1&inbox=1'} className="underline block">
                Reconnect with optional inbox access
              </a>
              <Button
                variant="outline"
                onClick={async () =>
                  show(mail ? null : (await call('inbox')).messages || null)
                }
              >
                {mail ? 'Hide inbox' : 'Show latest emails'}
              </Button>
              {mail?.length === 0 && <p>Inbox empty</p>}
              {mail?.map((m) => (
                <a
                  key={m.id}
                  href={
                    'https://mail.google.com/mail/u/?authuser=' +
                    encodeURIComponent(m.address) +
                    '#inbox/' +
                    m.id
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="block border-t py-2"
                >
                  <b>{m.subject}</b> · {m.from}
                  <p>{m.snippet}</p>
                </a>
              ))}
              <div className="flex gap-3 flex-wrap">
                <Button onClick={refresh}>Refresh agenda</Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    if ((await call('disconnect')).ok) set({});
                  }}
                >
                  Disconnect
                </Button>
              </div>
              <form
                className="flex gap-3 flex-wrap items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget,
                    f = new FormData(form),
                    start = new Date(String(f.get('start'))),
                    end = new Date(String(f.get('end')));
                  if (end <= start) return toast.error('End must follow start');
                  if (
                    !(
                      await call('add', {
                        title: f.get('title'),
                        start: start.toISOString(),
                        end: end.toISOString(),
                      })
                    ).error
                  ) {
                    form.reset();
                    toast.success('Added to Google Calendar');
                    refresh();
                  }
                }}
              >
                <input
                  required
                  className="border p-3 rounded-xl"
                  placeholder="Event title"
                  name="title"
                />
                {['start', 'end'].map((n) => (
                  <label key={n} className="capitalize">
                    {n}
                    <input
                      className="block border p-2 rounded-xl"
                      required
                      type="datetime-local"
                      name={n}
                    />
                  </label>
                ))}
                <Button>Add to Google</Button>
              </form>
              {events.map((e, i) => (
                <a
                  className="block py-3 border-t"
                  key={i}
                  href={e.link}
                  target="_blank"
                  rel="noreferrer"
                >
                  <strong>{e.title || 'Busy'}</strong> ·{' '}
                  {e.start.length === 10
                    ? e.start
                    : new Date(e.start).toLocaleString()}
                </a>
              ))}
            </>
          ))}
    </section>
  );
}

function local(s: string) {
  if (s.length === 10) return s;
  const d = new Date(s);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function FamilyAgenda() {
  const [month, setMonth] = useState(() => new Date()),
    [events, list] = useState<any[]>([]),
    [editing, edit] = useState<any>(null),
    [busy, wait] = useState(false),
    [message, set] = useState('Loading…'),
    [version, reload] = useState(0);
  useEffect(() => {
    let active = true,
      loading = false;
    const start = new Date(month.getFullYear(), month.getMonth(), 1),
      end = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        const r = await (
          await fetch(api, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'family', start, end }),
          })
        ).json();
        if (active) {
          list(r.events || []);
          set(r.error || 'Updated ' + new Date().toLocaleTimeString());
        }
      } catch {
        if (active) set('Offline · refresh to retry');
      } finally {
        loading = false;
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [month, version]);
  async function save(action: string, values: object = {}) {
    wait(true);
    try {
      const r = await call(action, {
        id: editing.id,
        etag: editing.etag,
        ...values,
      });
      if (r.ok) {
        edit(null);
        reload((v) => v + 1);
        toast.success('Updated Google Calendar');
      }
    } finally {
      wait(false);
    }
  }
  return (
    <section className="border rounded-3xl p-5 bg-card space-y-4 mb-6">
      <h2 className="text-2xl font-bold">Shared Google Calendar</h2>
      <p>
        Changes here apply to everyone. The local calendar below stays separate.
      </p>
      <div className="flex flex-wrap gap-3 items-center">
        <Button
          variant="outline"
          onClick={() =>
            setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
          }
        >
          Previous
        </Button>
        <b>
          {month.toLocaleDateString('en-US', {
            month: 'long',
            year: 'numeric',
          })}
        </b>
        <Button
          variant="outline"
          onClick={() =>
            setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
          }
        >
          Next
        </Button>
        <Button onClick={() => reload((v) => v + 1)}>Refresh</Button>
        <Button onClick={() => edit({ title: '', start: '', end: '' })}>
          Add shared event
        </Button>
      </div>
      <p role="status">{message}</p>
      {editing && (
        <form
          key={editing.id || 'new'}
          className="flex flex-wrap gap-3 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget),
              allDay = editing.start.length === 10;
            const value = (n: string) =>
              allDay
                ? String(f.get(n))
                : new Date(String(f.get(n))).toISOString();
            save(editing.id ? 'edit' : 'create', {
              title: f.get('title'),
              start: value('start'),
              end: value('end'),
              allDay,
            });
          }}
        >
          <input
            name="title"
            className="border rounded-xl p-3"
            required
            placeholder="Title"
            defaultValue={editing.title}
          />
          {['start', 'end'].map((n) => (
            <label key={n}>
              {n === 'end' && editing.start.length === 10
                ? 'End (exclusive)'
                : n}
              <input
                required
                className="border p-2 block"
                name={n}
                type={editing.start.length === 10 ? 'date' : 'datetime-local'}
                defaultValue={editing[n] ? local(editing[n]) : ''}
              />
            </label>
          ))}
          <Button disabled={busy}>Save</Button>
          <Button type="button" variant="outline" onClick={() => edit(null)}>
            Cancel
          </Button>
          {editing.id && (
            <Button
              disabled={busy}
              type="button"
              variant="destructive"
              onClick={() => {
                if (
                  confirm(
                    'Delete this occurrence from the shared Google calendar?',
                  )
                )
                  save('remove');
              }}
            >
              Delete
            </Button>
          )}
        </form>
      )}
      <div className="max-h-96 overflow-auto">
        {events.map((e) => (
          <button
            key={e.id}
            className="w-full border-t text-left py-4 hover:bg-muted"
            onClick={() => edit(e)}
          >
            <b>{e.title}</b> ·{' '}
            {e.start.length === 10
              ? e.start
              : new Date(e.start).toLocaleString()}{' '}
            {e.repeat ? '· recurring occurrence' : ''}{' '}
            <span className="float-right underline">Edit</span>
          </button>
        ))}
      </div>
    </section>
  );
}
