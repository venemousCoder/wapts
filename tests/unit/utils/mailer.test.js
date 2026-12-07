describe('mailer utility', () => {
  const originalEnv = process.env;
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.resetModules();
    process.env = {
      ...originalEnv,
      NODE_ENV: 'development',
      MAILTRAP_API_KEY: 'test_api_key',
      MAILTRAP_INBOX_ID: '',
      MAILTRAP_HOST: 'sandbox.api.mailtrap.io',
      MAILTRAP_PORT: '2525',
      MAILTRAP_USER: 'smtp_user',
      MAILTRAP_PASS: 'smtp_pass'
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('sends email via Mailtrap Sandbox HTTPS API and caches auto-discovered inbox ID', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ id: 101 }]
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ id: 202 }]
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, message_ids: ['msg-1'] })
      });

    const mailer = require('../../../utils/mailer');
    const result = await mailer.sendMail('student@example.com', 'Welcome', 'Hello body');

    expect(result).toEqual({ success: true, message_ids: ['msg-1'] });
    expect(global.fetch).toHaveBeenNthCalledWith(
      1,
      'https://mailtrap.io/api/accounts',
      expect.objectContaining({
        headers: { 'Api-Token': 'test_api_key' }
      })
    );
    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      'https://mailtrap.io/api/accounts/101/inboxes',
      expect.objectContaining({
        headers: { 'Api-Token': 'test_api_key' }
      })
    );
    expect(global.fetch).toHaveBeenNthCalledWith(
      3,
      'https://sandbox.api.mailtrap.io/api/send/202',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test_api_key'
        })
      })
    );
  });

  test('normalizes sandbox.api.mailtrap.io to sandbox.smtp.mailtrap.io with bounded timeouts in SMTP fallback', async () => {
    process.env.MAILTRAP_API_KEY = '';

    const sendMailMock = jest.fn().mockResolvedValue({ messageId: 'smtp-1' });
    const createTransportMock = jest.fn().mockReturnValue({ sendMail: sendMailMock });
    jest.doMock('nodemailer', () => ({ createTransport: createTransportMock }));

    const mailer = require('../../../utils/mailer');
    const result = await mailer.sendMail('hod@example.com', 'HOD Account', 'Credentials');

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'sandbox.smtp.mailtrap.io',
        port: 2525,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 8000
      })
    );
    expect(result).toEqual({ messageId: 'smtp-1' });
  });
});
