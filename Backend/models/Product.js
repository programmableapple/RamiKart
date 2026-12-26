// @/models/Product.js
const mongoose = require('mongoose');

const ProductSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  images: [{ type: String }],
  price: { type: Number, required: true, min: 0.01 },
  stock: { type: Number, default: 0, min: 0 },
  category: { type: String, required: true },
  seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tags: [{ type: String }],
  active: { type: Boolean, default: true }
}, { timestamps: true });

ProductSchema.index({ active: 1, createdAt: -1 });
ProductSchema.index({ seller: 1 });

module.exports = mongoose.model('Product', ProductSchema);
