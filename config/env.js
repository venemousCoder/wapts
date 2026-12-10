require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 3000,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/wapts?retryWrites=false',
  SESSION_SECRET: process.env.SESSION_SECRET || 'wapts_super_secret_session',
  NODE_ENV: process.env.NODE_ENV || 'development',
  MAILTRAP_API_KEY: process.env.MAILTRAP_API_KEY || '',
  MAILTRAP_INBOX_ID: process.env.MAILTRAP_INBOX_ID || '',
  MAILTRAP_HOST: process.env.MAILTRAP_HOST || 'sandbox.smtp.mailtrap.io',
  MAILTRAP_PORT: Number(process.env.MAILTRAP_PORT) || 2525,
  MAILTRAP_USER: process.env.MAILTRAP_USER || '',
  MAILTRAP_PASS: process.env.MAILTRAP_PASS || '',
  MAILTRAP_FROM_EMAIL: process.env.MAILTRAP_FROM_EMAIL || 'noreply@wapts.edu',
  MAILTRAP_FROM_NAME: process.env.MAILTRAP_FROM_NAME || 'WAPTS System',
  RP_NAME: process.env.RP_NAME,
  RP_ID: process.env.RP_ID,
  RP_ORIGIN: process.env.RP_ORIGIN
};
