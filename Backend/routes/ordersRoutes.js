// orderRoutes.js
const express = require('express');
const router = express.Router();
const orderController = require('../controllers/ordersController');
const verifyToken = require('../middleware/authMiddleware');
const isAdmin = require('../middleware/adminMiddleware');
const {
  verifyOrderAccess,
  validateOrderData,
  validateOrderStatusUpdate,
  canCancelOrder
} = require('../middleware/ordersMiddleware');
const { validateId } = require('../utils/validation');

// Create a new order
router.post('/', verifyToken, validateOrderData, orderController.createOrder);

// Get user's orders
router.get('/user', verifyToken, orderController.getUserOrders);

// Get a specific order
router.get('/:id', validateId('id'), verifyToken, verifyOrderAccess, orderController.getOrderById);

// Update order status (admin only)
router.patch('/:id/status', validateId('id'), verifyToken, isAdmin, verifyOrderAccess, validateOrderStatusUpdate, orderController.updateOrderStatus);

// Cancel order
router.patch('/:id/cancel', validateId('id'), verifyToken, verifyOrderAccess, canCancelOrder, orderController.cancelOrder);
router.post('/:id/cancel', validateId('id'), verifyToken, verifyOrderAccess, canCancelOrder, orderController.cancelOrder);

// Delete order
router.delete('/:id', validateId('id'), verifyToken, verifyOrderAccess, orderController.deleteOrder);

module.exports = router;
