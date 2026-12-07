const { validationResult } = require('express-validator');
const ResponseHandler = require('../utils/responseHandler');

const ACTION_SUFFIX_RE = /\/(?:[0-9a-fA-F]{24}\/)?(?:edit|toggle-status|bulk-action|recommended|add|remove|approve|reject|publish|publish-all|close|compile|submit|submit-all|assign|assign-lecturer|scores|cohort-registration|edit-reg-number)$/;

const POST_PATH_REDIRECT_MAP = {
  '/admin/sessions': '/admin/calendar',
  '/admin/semesters': '/admin/calendar'
};

function resolveRedirectTarget(req, errorMessage) {
  const referer = (typeof req.header === 'function' ? req.header('Referer') : null)
    || (req.headers && (req.headers.referer || req.headers.Referer));

  let targetPath = '';

  if (referer) {
    try {
      const parsed = new URL(referer, 'http://localhost');
      targetPath = parsed.pathname + parsed.search;
    } catch (_) {
      targetPath = referer;
    }
  } else {
    const cleanOriginalUrl = (req.originalUrl || req.baseUrl || '/').split('?')[0];
    if (POST_PATH_REDIRECT_MAP[cleanOriginalUrl]) {
      targetPath = POST_PATH_REDIRECT_MAP[cleanOriginalUrl];
    } else {
      const stripped = cleanOriginalUrl.replace(ACTION_SUFFIX_RE, '');
      targetPath = stripped || req.baseUrl || '/';
    }
  }

  try {
    const url = new URL(targetPath, 'http://localhost');
    url.searchParams.delete('success');
    url.searchParams.set('error', errorMessage);
    return `${url.pathname}${url.search}`;
  } catch (_) {
    const sep = targetPath.includes('?') ? '&' : '?';
    return `${targetPath}${sep}error=${encodeURIComponent(errorMessage)}`;
  }
}

const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) {
    return next();
  }
  const errorArray = errors.array();
  const extractedErrors = errorArray.map(err => ({ [err.path || err.param || 'field']: err.msg }));

  // If this is an API request (expects JSON)
  const acceptHeader = (req.headers && req.headers.accept) || '';
  if (req.xhr || acceptHeader.indexOf('json') > -1 || (req.originalUrl && (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/auth/login')))) {
    return ResponseHandler.error(res, 'Validation failed', 422, extractedErrors);
  }

  // If this is a standard web request
  if (req.session) {
    req.session.errors = extractedErrors;
  }

  const errorMessage = `Validation failed: ${errorArray.map(err => err.msg).join(', ')}`;
  return res.redirect(resolveRedirectTarget(req, errorMessage));
};

module.exports = {
  validate
};
