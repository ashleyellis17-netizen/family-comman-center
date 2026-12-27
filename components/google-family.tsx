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
