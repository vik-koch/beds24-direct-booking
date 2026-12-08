import { cached, reported, told } from './cache';

describe('cached', () => {
  let time = 0;
  const now = () => time;
  beforeEach(() => (time = 0));

  it('serves a fresh answer without asking again', async () => {
    const load = vi.fn(async () => time);
    const get = cached(load, 100, 1000, 50, now);
    expect(await get()).toBe(0);
    time = 99;
    expect(await get()).toBe(0);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('serves a stale answer while it refreshes behind it', async () => {
    const load = vi.fn(async () => time);
    const get = cached(load, 100, 1000, 50, now);
    await get();
    time = 150;
    expect(await get()).toBe(0);
    await new Promise((settle) => setTimeout(settle));
    expect(await get()).toBe(150);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('renews on request with an answer asked after the request, also behind a running call', async () => {
    let calls = 0;
    const get = cached(async () => ++calls, 100, 1000, 50, now);
    expect(await get()).toBe(1);
    expect(await get.renew()).toBe(2);
    expect(await get()).toBe(2);
    // A stale answer starts a call behind it, which may predate the change.
    time = 150;
    expect(await get()).toBe(2);
    expect(await get.renew()).toBe(4);
    expect(await get()).toBe(4);
  });

  it('lets reads wait for a renewal, and serves the last answer if it fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const calls: { resolve: (value: number) => void; reject: (error: Error) => void }[] = [];
    const get = cached(
      () => new Promise<number>((resolve, reject) => calls.push({ resolve, reject })),
      100,
      1000,
      50,
      now,
    );
    // The call the cache makes as the `n`th.
    const call = async (n: number) => (await vi.waitFor(() => calls[n - 1] ?? Promise.reject()))!;
    const first = get();
    (await call(1)).resolve(1);
    expect(await first).toBe(1);
    const renewed = get.renew();
    const read = get();
    (await call(2)).resolve(2);
    expect(await read).toBe(2);
    expect(await renewed).toBe(2);
    const failing = get.renew();
    const after = get();
    (await call(3)).reject(new Error('down'));
    await expect(failing).rejects.toThrow('down');
    expect(await after).toBe(2);
    // A refresh does not hold reads.
    void get.refresh().catch(() => undefined);
    expect(await get()).toBe(2);
  });

  it('keeps the last good answer while Beds24 fails, until it is too old', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let fail = false;
    const get = cached(
      async () => {
        if (fail) throw new Error('down');
        return time;
      },
      100,
      1000,
      50,
      now,
    );
    await get();
    fail = true;
    time = 500;
    expect(await get()).toBe(0);
    time = 1000;
    await expect(get()).rejects.toThrow('down');
  });

  it('shares one call between callers at the same moment', async () => {
    const load = vi.fn(async () => time);
    const get = cached(load, 100, 1000, 50, now);
    expect(await Promise.all([get(), get()])).toEqual([0, 0]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('waits a pause after a failure before it asks Beds24 again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const load = vi.fn(async () => {
      throw new Error('down');
    });
    const get = cached(load, 100, 1000, 50, now);
    await expect(get()).rejects.toThrow('down');
    time = 49;
    await expect(get()).rejects.toThrow('down');
    expect(load).toHaveBeenCalledTimes(1);
    time = 50;
    await expect(get()).rejects.toThrow('down');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('logs a failure once, in one line, however many pages meet it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const get = cached(
      async () => {
        throw new Error('Beds24 answered 401 to /properties');
      },
      100,
      1000,
      50,
      now,
    );
    const errors = await Promise.all([1, 2].map(() => get().catch((error: unknown) => error)));
    // During the pause the same failure answers, and is not logged again.
    time = 20;
    errors.push(await get().catch((error: unknown) => error));
    expect(log).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith('Beds24 refresh failed: Beds24 answered 401 to /properties');
    expect(errors.every(reported)).toBe(true);
    expect(reported(new Error('elsewhere'))).toBe(false);
  });

  it('does not log a failure that was told otherwise, such as an alert to the host', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const get = cached(
      async () => {
        throw told(new Error('Beds24 answered 401 to the token refresh'));
      },
      100,
      1000,
      50,
      now,
    );
    expect(reported(await get().catch((error: unknown) => error))).toBe(true);
    expect(log).not.toHaveBeenCalled();
  });

  it('does not refresh a stale answer behind it during the pause', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let fail = false;
    const load = vi.fn(async () => {
      if (fail) throw new Error('down');
      return time;
    });
    const get = cached(load, 100, 1000, 50, now);
    await get();
    fail = true;
    time = 200;
    expect(await get()).toBe(0);
    await new Promise((settle) => setTimeout(settle));
    time = 220;
    expect(await get()).toBe(0);
    expect(load).toHaveBeenCalledTimes(2);
    time = 260;
    expect(await get()).toBe(0);
    expect(load).toHaveBeenCalledTimes(3);
  });
});
