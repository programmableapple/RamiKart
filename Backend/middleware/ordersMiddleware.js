// ordersMiddleware.js
const Order = require("../models/Order");
const logger = require("../controllers/logger");
const { isId, cleanString } = require("../utils/validation");

// Which status each order can move to next
const NEXT_STATUSES = {
  pending: ['paid', 'shipped', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: []
};

const reject = (res, message) => res.status(400).json({ success: false, message });

/**
 * Middleware to verify if user can access a specific order
 */
const verifyOrderAccess = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // Check if the user is the buyer or an admin
    if (order.buyer.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: "Access denied. You don't have permission to access this order" });
    }

    // Add order to request object for further use
    req.order = order;
    next();
  } catch (error) {
    logger.error(`Error verifying order access: ${error.message}`);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

/**
 * Middleware to validate order data. Puts the cleaned order in req.orderData.
 */
const validateOrderData = (req, res, next) => {
  const { items, paymentInfo, shippingAddress } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return reject(res, 'Order must contain at least one item.');
  }
  if (items.length > 100) return reject(res, 'Order has too many items.');

  // Combine repeated products into one line
  const quantities = new Map();
  for (const item of items) {
    if (!isId(item?.product) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10000) {
      return reject(res, 'Each item must have a valid product ID and a whole-number quantity.');
    }
    const id = item.product.toLowerCase();
    quantities.set(id, (quantities.get(id) || 0) + item.quantity);
  }

  const paymentMethod = cleanString(paymentInfo?.method);
  if (!paymentMethod || paymentMethod.length > 50) {
    return reject(res, 'Payment information is required.');
  }

  const address = {};
  for (const field of ['street', 'city', 'state', 'country', 'zip']) {
    address[field] = cleanString(shippingAddress?.[field]);
    if (address[field].length > 200) return reject(res, 'Shipping address is too long.');
  }
  if (!address.street || !address.city || !address.zip || !address.country) {
    return reject(res, 'Complete shipping address is required.');
  }

  req.orderData = {
    items: [...quantities].map(([product, quantity]) => ({ product, quantity })),
    paymentMethod,
    shippingAddress: address
  };
  next();
};

/**
 * Middleware to validate order status updates
 */
const validateOrderStatusUpdate = (req, res, next) => {
  const status = req.body?.status;
  const validStatuses = Object.keys(NEXT_STATUSES);

  if (!validStatuses.includes(status)) {
    return reject(res, `Invalid status. Status must be one of: ${validStatuses.join(', ')}.`);
  }
  if (!NEXT_STATUSES[req.order.status].includes(status)) {
    return reject(res, `An order that is ${req.order.status} cannot be changed to ${status}.`);
  }
  next();
};

/**
 * Middleware to check if order can be cancelled
 */
const canCancelOrder = (req, res, next) => {
  if (!NEXT_STATUSES[req.order.status].includes('cancelled')) {
    return reject(res, `Cannot cancel orders that are already ${req.order.status}.`);
  }
  next();
};

module.exports = {
  verifyOrderAccess,
  validateOrderData,
  validateOrderStatusUpdate,
  canCancelOrder
};
