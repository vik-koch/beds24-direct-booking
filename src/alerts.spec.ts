import Mail from 'nodemailer/lib/mailer';
import { alert, alertState } from './alerts';
import site from './content/generated/site';

// The state lives as long as the process, so each test names its own failures.
describe('alerts to the host', () => {
  // A mail is sent a moment after its log.
  const sent = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    return vi.mocked(Mail.prototype.sendMail).mock.calls.map(([mail]) => mail);
  };
  beforeEach(() => {
    vi.stubEnv('SMTP_URL', 'smtps://alerts%40example.com:k%2Fy@smtp.example.com:465');
    vi.stubEnv('ALERT_TO', 'host@example.com');
    vi.spyOn(Mail.prototype, 'sendMail').mockResolvedValue({} as never); // The promise's overload.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('logs and mails an event each time, from the SMTP login', async () => {
    alert('Booking 1 is held without a checkout: cancel it in Beds24');
    alert('Booking 1 is held without a checkout: cancel it in Beds24');
    expect(console.error).toHaveBeenCalledTimes(2);
    expect((await sent())[1]).toEqual({
      from: 'alerts@example.com',
      to: 'host@example.com',
      subject: 'Booking 1 is held without a checkout: cancel it in Beds24',
      text: `Booking 1 is held without a checkout: cancel it in Beds24\n\nSent by ${site.url}\n`,
    });
  });

  it("mails from alerts@ the site's host where the SMTP login is no address", async () => {
    vi.stubEnv('SMTP_URL', 'smtps://apikey:secret@smtp.example.com:465');
    alert('Booking 4 is held without a checkout: cancel it in Beds24');
    expect((await sent())[0].from).toBe(`alerts@${new URL(site.url).hostname}`);
  });

  it('logs and mails a standing failure when it begins, changes and ends, not while it stands', async () => {
    alertState('a', null, 'A ended');
    alertState('a', 'A failed\nfor two reasons', 'A ended', 'Beds24 answered 500');
    alertState('a', 'A failed\nfor two reasons', 'A ended', 'Beds24 did not answer');
    alertState('a', 'A failed', 'A ended');
    alertState('a', null, 'A ended');
    alertState('a', null, 'A ended');
    const mails = await sent();
    expect(mails.map(({ subject }) => subject)).toEqual(['A failed', 'A failed', 'A ended']);
    expect(mails[0].text).toContain('A failed\nfor two reasons\nBeds24 answered 500');
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ['A failed\nfor two reasons\nBeds24 answered 500'],
      ['A failed'],
    ]);
    expect(console.log).toHaveBeenCalledExactlyOnceWith('A ended');
  });

  it('logs and mails nothing more without an address and a sending service', async () => {
    vi.stubEnv('ALERT_TO', '');
    alert('Booking 2 is held without a checkout: cancel it in Beds24');
    vi.stubEnv('ALERT_TO', 'host@example.com');
    vi.stubEnv('SMTP_URL', '');
    alertState('b', 'B failed', 'B ended');
    expect(await sent()).toEqual([]);
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it('logs a mail that a malformed SMTP_URL keeps from being sent, and goes on', async () => {
    vi.stubEnv('SMTP_URL', 'smtps://alerts%E0:key@smtp.example.com:465');
    expect(() => alertState('c', 'C failed', 'C ended')).not.toThrow();
    expect(await sent()).toEqual([]);
    expect(console.error).toHaveBeenLastCalledWith(
      'An alert to the host was not sent: URI malformed',
    );
  });

  it('logs a mail that was not sent', async () => {
    vi.mocked(Mail.prototype.sendMail).mockRejectedValue(new Error('Invalid login'));
    alert('Booking 3 is held without a checkout: cancel it in Beds24');
    await vi.waitFor(() =>
      expect(console.error).toHaveBeenLastCalledWith(
        'An alert to the host was not sent: Invalid login',
      ),
    );
  });
});
