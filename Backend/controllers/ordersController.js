// orderController.js
const Product = require('../models/Product');
const Order = require('../models/Order');
const logger = require("./logger");

const serverError = (res, action, error) => {
  logger.error(`Error ${action}: ${error.message}`);
  return res.status(500).json({ success: false, message: 'Server Error' });
};

/** Put the items of an order back in stock. */
const restoreStock = async (items) => {
  for (const item of items) {
    await Product.updateOne({ _id: item.product }, { $inc: { stock: item.quantity } });
  }
};

exports.createOrder = async (req, res) => {
  // Cleaned by validateOrderData
  const { items, paymentMethod, shippingAddress } = req.orderData;
  const reserved = [];

  try {
    for (const { product: productId, quantity } of items) {
      // Atomically check stock and decrement
      // This ensures that if multiple users try to buy the last item, only one succeeds.
      const product = await Product.findOneAndUpdate(
        { _id: productId, stock: { $gte: quantity }, active: true, price: { $gt: 0 } },
        { $inc: { stock: -quantity } },
        { returnDocument: 'after' }
      );

      if (!product) {
        await restoreStock(reserved);
        return res.status(400).json({
          success: false,
          message: `Product with ID ${productId} is out of stock or requested quantity is unavailable.`
        });
      }

      reserved.push({ product: product._id, quantity, priceAtPurchase: product.price });
    }

    const total = reserved.reduce((sum, item) => sum + item.priceAtPurchase * item.quantity, 0);

    const order = await Order.create({
      buyer: req.user.id,
      items: reserved,
      total: Math.round(total * 100) / 100,
      // The buyer picks the method, never the payment status
      paymentInfo: { method: paymentMethod, status: 'pending' },
      shippingAddress
    });

    res.status(201).json({ success: true, message: 'Order placed successfully', order });
  } catch (error) {
    await restoreStock(reserved).catch((err) =>
      logger.error(`Could not restore stock after a failed order: ${err.message}`));
    return serverError(res, 'creating order', error);
  }
};

exports.getUserOrders = async (req, res) => {
  try {
    const orders = await Order.find({ buyer: req.user.id }).populate('items.product');
    res.status(200).json({ success: true, orders });
  } catch (error) {
    return serverError(res, 'fetching user orders', error);
  }
};

// verifyOrderAccess has already checked that this is the buyer or an admin
exports.getOrderById = async (req, res) => {
  try {
    const order = await req.order.populate('items.product');
    res.status(200).json({ success: true, order });
  } catch (error) {
    return serverError(res, 'fetching order by ID', error);
  }
};

/**
 * Move an order from its current status to a new one.
 * The status is part of the query, so of several simultaneous requests only one
 * succeeds and stock is restored once. Returns null if the order had already changed.
 */
const changeStatus = async (order, status) => {
  const changes = { status };
  if (status === 'paid') changes['paymentInfo.status'] = 'paid';

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    { $set: changes },
    { returnDocument: 'after' }
  );
  if (updated && status === 'cancelled') await restoreStock(updated.items);
  return updated;
};

const sendStatusResult = (res, order, message) =>
  order
    ? res.status(200).json({ success: true, message, order })
    : res.status(409).json({ success: false, message: 'This order was just changed. Refresh and try again.' });

exports.cancelOrder = async (req, res) => {
  try {
    const order = await changeStatus(req.order, 'cancelled');
    return sendStatusResult(res, order, 'Order cancelled successfully');
  } catch (error) {
    return serverError(res, 'canceling order', error);
  }
};

// validateOrderStatusUpdate has already checked that this change is allowed
exports.updateOrderStatus = async (req, res) => {
  try {
    const order = await changeStatus(req.order, req.body.status);
    if (order) logger.success(`Order ${order._id} set to ${order.status} by admin ${req.user.id}`);
    return sendStatusResult(res, order, 'Order status updated successfully');
  } catch (error) {
    return serverError(res, 'updating order status', error);
  }
};

exports.deleteOrder = async (req, res) => {
  try {
    // Ensure only the buyer can delete their order
    if (req.order.buyer.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Unauthorized. You can only delete your own orders.' });
    }

    // Paid and shipped orders are still in progress, so their record has to stay
    const order = await Order.findOneAndDelete({
      _id: req.order._id,
      status: { $in: ['pending', 'cancelled', 'delivered'] }
    });
    if (!order) {
      return res.status(409).json({
        success: false,
        message: 'Orders that are paid or shipped cannot be deleted.'
      });
    }

    // Only a pending order still holds stock that was never sent out
    if (order.status === 'pending') await restoreStock(order.items);

    return res.status(200).json({ success: true, message: 'Order deleted successfully' });
  } catch (error) {
    return serverError(res, 'deleting order', error);
  }
};
