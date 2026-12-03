import Mail from 'nodemailer/lib/mailer';
import { alert, alertState } from './alerts';
import site from './content/generated/site';

// The state lives as long as the process, so each test names its own failures.
describe('alerts to the host', () => {
  const sent = () => vi.mocked(Mail.prototype.sendMail).mock.calls.map(([mail]) => mail);
  beforeEach(() => {
    vi.stubEnv('SMTP_URL', 'smtp://alerts:key@smtp.example.com:587');
    vi.stubEnv('ALERT_TO', 'host@example.com');
    vi.spyOn(Mail.prototype, 'sendMail').mockResolvedValue({} as never); // The promise's overload, not the callback's.;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('mails an event once from the site, and logs it each time', () => {
    alert('Booking 1 is held without a checkout: cancel it in Beds24');
    alert('Booking 1 is held without a checkout: cancel it in Beds24');
    expect(console.error).toHaveBeenCalledTimes(2);
    expect(Mail.prototype.sendMail).toHaveBeenCalledOnce();
    expect(Mail.prototype.sendMail).toHaveBeenCalledWith({
      from: `alerts@${new URL(site.url).hostname}`,
      to: 'host@example.com',
      subject: 'Booking 1 is held without a checkout: cancel it in Beds24',
      text: `Booking 1 is held without a checkout: cancel it in Beds24\n\nSent by ${site.url}\n`,
    });
  });

  it('mails a standing failure when it begins, changes and ends, not while it stands', () => {
    alertState('a', null, 'A ended');
    alertState('a', 'A failed\nfor two reasons', 'A ended');
    alertState('a', 'A failed\nfor two reasons', 'A ended');
    alertState('a', 'A failed', 'A ended');
    alertState('a', null, 'A ended');
    alertState('a', null, 'A ended');
    expect(sent().map(({ subject }) => subject)).toEqual(['A failed', 'A failed', 'A ended']);
    expect(sent()[0].text).toContain('A failed\nfor two reasons');
  });

  it('mails nothing without an address and a sending service', () => {
    vi.stubEnv('ALERT_TO', '');
    alert('Booking 2 is held without a checkout: cancel it in Beds24');
    vi.stubEnv('ALERT_TO', 'host@example.com');
    vi.stubEnv('SMTP_URL', '');
    alertState('b', 'B failed', 'B ended');
    expect(Mail.prototype.sendMail).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledOnce();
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
