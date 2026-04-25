// Success response
const successResponse = (res, statusCode = 200, message = 'Success', data = null) => {
  const response = { success: true, message };
  if (data) response.data = data;
  return res.status(statusCode).json(response);
};

// Error response
const errorResponse = (res, statusCode = 500, message = 'Internal Server Error', error = null) => {
  const response = { success: false, message };
  if (error && process.env.NODE_ENV === 'development') response.error = error;
  return res.status(statusCode).json(response);
};

// Pagination helper
const paginate = (page = 1, limit = 20) => {
  page = parseInt(page);
  limit = parseInt(limit);
  const offset = (page - 1) * limit;
  return { limit, offset, page };
};

module.exports = { successResponse, errorResponse, paginate };
