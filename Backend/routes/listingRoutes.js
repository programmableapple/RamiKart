const express = require("express");
const router = express.Router();
const upload = require("../middleware/uploadMiddleware");
const listingController = require("../controllers/listingController");
const verifyToken = require("../middleware/authMiddleware");
const { optionalAuth } = require("../middleware/authMiddleware");
const isAdmin = require("../middleware/adminMiddleware");
const { validateId } = require("../utils/validation");

router.get("/all", verifyToken, isAdmin, listingController.getAllListings);

router.get("/mine", verifyToken, listingController.getMyListings);
router.post("/", verifyToken, upload.array("images", 10), listingController.createListing);
router.get("/", listingController.getListings);
router.get("/:id", validateId("id"), optionalAuth, listingController.getListingById);
// Update a listing (requires authentication and handling file uploads)
router.patch("/:id", validateId("id"), verifyToken, upload.array("images", 10), listingController.updateListing);
router.post("/:productId/reviews", validateId("productId"), verifyToken, listingController.submitReview);
router.delete("/:id", validateId("id"), verifyToken, listingController.deleteListing);


module.exports = router;
