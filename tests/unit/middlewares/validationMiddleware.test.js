/**
 * Unit Tests: validationMiddleware
 * TC-VALMW-001 through TC-VALMW-004
 */
const { validationResult } = require('express-validator');
const { validate } = require('../../../middlewares/validationMiddleware');

jest.mock('express-validator', () => ({
  validationResult: jest.fn()
}));

describe('validationMiddleware', () => {
  let req, res, next;

  beforeEach(() => {
    req = {
      xhr: false,
      headers: { accept: 'text/html' },
      originalUrl: '/admin/users',
      baseUrl: '/admin',
      session: {}
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      redirect: jest.fn()
    };
    next = jest.fn();
  });

  test('TC-VALMW-001: should call next when no validation errors', () => {
    validationResult.mockReturnValue({ isEmpty: () => true, array: () => [] });
    validate(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test('TC-VALMW-002: should return 422 JSON with field path for API requests with errors', () => {
    validationResult.mockReturnValue({
      isEmpty: () => false,
      array: () => [{ path: 'email', msg: 'Email is required' }]
    });
    req.originalUrl = '/api/users';
    validate(req, res, next);
    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        errors: [{ email: 'Email is required' }]
      })
    );
  });

  test('TC-VALMW-003: should redirect to originalUrl path without falling back to /admin when Referer is missing', () => {
    validationResult.mockReturnValue({
      isEmpty: () => false,
      array: () => [{ path: 'lastName', msg: 'lastName is required' }]
    });
    validate(req, res, next);
    expect(res.redirect).toHaveBeenCalledWith('/admin/users?error=Validation+failed%3A+lastName+is+required');
    expect(req.session.errors).toEqual([{ lastName: 'lastName is required' }]);
  });

  test('TC-VALMW-004: should preserve Referer pathname and replace success param with error param', () => {
    validationResult.mockReturnValue({
      isEmpty: () => false,
      array: () => [{ path: 'lastName', msg: 'lastName is required' }]
    });
    req.headers.referer = 'https://wapts.onrender.com/admin/users?success=true';
    validate(req, res, next);
    expect(res.redirect).toHaveBeenCalledWith('/admin/users?error=Validation+failed%3A+lastName+is+required');
  });
});
