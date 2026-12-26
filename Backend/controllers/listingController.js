const Product = require("../models/Product");
const Order = require("../models/Order");
const Review = require("../models/Review");
const logger = require("./logger");
const { cleanString, getPaging } = require("../utils/validation");

// Emails are only shown to admins
const PUBLIC_SELLER = "name userName";

const isOwnerOrAdmin = (user, sellerId) =>
  Boolean(user) && (sellerId.toString() === user.id || user.role === "admin");

/**
 * Check and convert the listing fields that were sent.
 * Form uploads send everything as text, so numbers are converted here.
 * Fields that were not sent are left out of `values`.
 */
const parseListing = (body = {}) => {
  const values = {};
  const fail = (error) => ({ error });

  if (body.title !== undefined) {
    values.title = cleanString(body.title);
    if (!values.title || values.title.length > 200) return fail("Title must be 1-200 characters");
  }
  if (body.description !== undefined) {
    values.description = cleanString(body.description);
    if (values.description.length > 5000) return fail("Description is too long");
  }
  if (body.category !== undefined) {
    values.category = cleanString(body.category);
    if (!values.category || values.category.length > 100) return fail("Category is required");
  }
  if (body.price !== undefined) {
    const price = body.price === "" ? NaN : Math.round(Number(body.price) * 100) / 100;
    if (!(price >= 0.01 && price <= 1000000)) return fail("Price must be between 0.01 and 1,000,000");
    values.price = price;
  }
  if (body.stock !== undefined) {
    const stock = body.stock === "" ? NaN : Number(body.stock);
    if (!Number.isInteger(stock) || stock < 0 || stock > 1000000) {
      return fail("Stock must be a whole number, 0 or more");
    }
    values.stock = stock;
  }
  if (body.tags !== undefined) {
    values.tags = [].concat(body.tags).map(cleanString).filter(Boolean);
    if (values.tags.length > 30 || values.tags.some((tag) => tag.length > 50)) {
      return fail("Use up to 30 tags of 50 characters each");
    }
  }
  if (body.active !== undefined) {
    values.active = body.active === "true" || body.active === true;
  }
  return { values };
};

const uploadedUrls = (req) => (req.files || []).map((file) => `/uploads/${file.filename}`);

/**
 * POST /api/listings
 * Create a new product listing.
 * The authenticated user's id (req.user.id) is set as the seller.
 */
exports.createListing = async (req, res) => {
  const { values, error } = parseListing(req.body);
  if (error) return res.status(400).json({ message: error });
  if (!values.title || !values.category || values.price === undefined) {
    return res.status(400).json({ message: "Title, category and price are required" });
  }

  try {
    const newProduct = await Product.create({
      ...values,
      images: uploadedUrls(req),
      seller: req.user.id,
    });

    logger.success(`Product listing created by seller ${req.user.name}`);
    logger.info(`║ Product ID: ${newProduct._id}`);
    return res.status(201).json({ message: "Listing created successfully", product: newProduct });
  } catch (err) {
    logger.error("Error creating listing: " + err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * GET /api/listings?page=1&limit=50
 * Retrieve active product listings, newest first (at most 100 per page).
 */
exports.getListings = async (req, res) => {
  try {
    const { limit, skip } = getPaging(req.query);
    const products = await Product.find({ active: true })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate("seller", PUBLIC_SELLER);
    return res.json(products);
  } catch (err) {
    logger.error("Error retrieving listings: " + err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * GET /api/listings/:id
 * Retrieve a single product listing by its id.
 * Hidden listings are only visible to their seller and admins.
 */
exports.getListingById = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id).populate("seller", PUBLIC_SELLER);

    const visible = product &&
      (product.active || (product.seller && isOwnerOrAdmin(req.user, product.seller._id)));
    if (!visible) return res.status(404).json({ message: "Listing not found" });

    return res.json(product);
  } catch (err) {
    logger.error("Error retrieving listing by id: " + err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * PATCH /api/listings/:id
 * Update a product listing.
 * Only the seller who created the listing (or an admin) is allowed to update it.
 *
 * Images: `keepImages` lists the current images to keep, and uploaded files are added.
 * If neither is sent, the images stay as they are.
 */
exports.updateListing = async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;

  const { values, error } = parseListing(req.body);
  if (error) return res.status(400).json({ message: error });

  try {
    const product = await Product.findById(id);
    if (!product) {
      logger.warning(`Attempt to update non-existent listing ${id} by user ${userId}`);
      return res.status(404).json({ message: "Listing not found" });
    }

    if (!isOwnerOrAdmin(req.user, product.seller)) {
      logger.warning(`User ${userId} attempted to update listing ${id} which they do not own`);
      return res.status(403).json({ message: "Not authorized to update this listing" });
    }

    product.set(values);

    const keepImages = req.body?.keepImages;
    const newImages = uploadedUrls(req);
    if (keepImages !== undefined || newImages.length > 0) {
      const keep = [].concat(keepImages ?? []);
      // Only images already on this listing can be kept
      product.images = [...product.images.filter((image) => keep.includes(image)), ...newImages];
    }

    await product.save();
    logger.success(`Product listing ${id} updated by user ${userId}`);
    return res.status(200).json({ message: "Listing updated successfully", product });
  } catch (err) {
    logger.error("Error updating listing: " + err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * POST /api/listings/:productId/reviews
 * Submit a review for a product listing.
 * Only allowed if the user (buyer) has an order with status "delivered"
 * that includes the specified product.
 */
exports.submitReview = async (req, res) => {
  const { productId } = req.params;
  const { rating } = req.body || {};
  const comment = cleanString(req.body?.comment);
  const userId = req.user.id;

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ message: "Rating must be a whole number between 1 and 5" });
  }
  if (comment.length > 2000) return res.status(400).json({ message: "Comment is too long" });

  try {
    // Ensure the product exists.
    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ message: "Product not found" });

    // Check if the user has at least one delivered order that includes this product.
    const order = await Order.findOne({
      buyer: userId,
      status: "delivered",
      "items.product": productId
    });
    if (!order) {
      return res.status(403).json({
        message: "You can only review a product that you have purchased and received"
      });
    }

    const existingReview = await Review.findOne({ user: userId, product: productId });
    if (existingReview) {
      return res.status(400).json({ message: "You have already reviewed this product" });
    }

    const review = await Review.create({ user: userId, product: productId, rating, comment });

    logger.success(`Review submitted for product ${productId} by user ${userId}`);
    return res.status(201).json({ message: "Review submitted successfully", review });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: "You have already reviewed this product" });
    }
    logger.error("Error submitting review: " + err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};


/**
 * GET /api/listings/mine
 * Get all listings created by the authenticated user (seller).
 */
exports.getMyListings = async (req, res) => {
  try {
    const listings = await Product.find({ seller: req.user.id })
      .populate("seller", PUBLIC_SELLER);

    return res.status(200).json(listings);
  } catch (err) {
    logger.error(`Error retrieving user's own listings: ${err.message}`);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * DELETE /api/listings/:id
 * Delete a product listing.
 * Only the seller who created the listing (or an admin) is allowed to delete it.
 */
exports.deleteListing = async (req, res) => {
  const { id } = req.params;

  try {
    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ message: "Listing not found" });
    }

    if (!isOwnerOrAdmin(req.user, product.seller)) {
      return res.status(403).json({ message: "Not authorized to delete this listing" });
    }

    await Product.findByIdAndDelete(id);
    logger.success(`Product listing ${id} deleted by user ${req.user.id}`);
    return res.status(200).json({ message: "Listing deleted successfully" });
  } catch (err) {
    logger.error("Error deleting listing: " + err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * GET /api/listings/all?page=1&limit=50
 * Admin-only: Retrieve product listings (active and inactive) from all users.
 */
exports.getAllListings = async (req, res) => {
  try {
    const { limit, skip } = getPaging(req.query);
    const products = await Product.find({})
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate("seller", "name userName email");
    return res.json(products);
  } catch (err) {
    logger.error("Error retrieving all listings (admin): " + err.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};
