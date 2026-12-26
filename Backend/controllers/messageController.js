const Conversation = require("../models/Conversation");
const Message = require("../models/Message");
const User = require("../models/User");
const logger = require("./logger");
const { isId, cleanString, escapeRegex, getPaging } = require("../utils/validation");

/**
 * GET /api/messages/conversations
 * Get all conversations for the logged-in user, with participant info.
 */
exports.getConversations = async (req, res) => {
    try {
        const userId = req.user.id;

        const conversations = await Conversation.find({
            participants: userId,
        })
            .populate("participants", "name userName avatar")
            .sort({ lastMessageAt: -1 });

        // Count unread messages for all conversations in one query
        const counts = await Message.aggregate([
            {
                $match: {
                    conversation: { $in: conversations.map((conv) => conv._id) },
                    sender: { $ne: req.user._id },
                    read: false,
                },
            },
            { $group: { _id: "$conversation", count: { $sum: 1 } } },
        ]);
        const unread = new Map(counts.map(({ _id, count }) => [String(_id), count]));
        const conversationsWithUnread = conversations.map((conv) => ({
            ...conv.toObject(),
            unreadCount: unread.get(String(conv._id)) || 0,
        }));

        res.json({ conversations: conversationsWithUnread });
    } catch (err) {
        logger.error("Get Conversations Error: " + err.message);
        res.status(500).json({ message: "Server error" });
    }
};

/**
 * GET /api/messages/conversations/:conversationId
 * Get messages in a specific conversation, oldest first.
 * Returns the newest 50; pass ?before=<messageId> to get the ones before it.
 */
exports.getMessages = async (req, res) => {
    try {
        const userId = req.user.id;
        const { conversationId } = req.params;

        // Verify user is part of the conversation
        const conversation = await Conversation.findOne({
            _id: conversationId,
            participants: userId,
        });

        if (!conversation) {
            return res.status(404).json({ message: "Conversation not found" });
        }

        const { limit } = getPaging(req.query);
        const filter = { conversation: conversationId };

        if (req.query.before !== undefined) {
            const cursor = isId(req.query.before) &&
                await Message.findOne({ _id: req.query.before, conversation: conversationId });
            if (!cursor) return res.status(400).json({ message: "Invalid message id" });
            filter.$or = [
                { createdAt: { $lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
            ];
        }

        // Ask for one extra to know whether older messages remain
        const newestFirst = await Message.find(filter)
            .populate("sender", "name userName avatar")
            .sort({ createdAt: -1, _id: -1 })
            .limit(limit + 1);
        const hasMore = newestFirst.length > limit;

        res.json({ messages: newestFirst.slice(0, limit).reverse(), hasMore });
    } catch (err) {
        logger.error("Get Messages Error: " + err.message);
        res.status(500).json({ message: "Server error" });
    }
};

/**
 * POST /api/messages/conversations
 * Start a new conversation with another user, or return existing one.
 * Body: { participantId: string }
 */
exports.createConversation = async (req, res) => {
    try {
        const userId = req.user.id;
        const { participantId } = req.body || {};

        if (!isId(participantId)) {
            return res.status(400).json({ message: "A valid participantId is required" });
        }

        if (participantId === userId) {
            return res.status(400).json({ message: "Cannot start a conversation with yourself" });
        }

        // Check if participant exists
        const participant = await User.findById(participantId);
        if (!participant) {
            return res.status(404).json({ message: "User not found" });
        }

        // Check if conversation already exists between these two users
        let conversation = await Conversation.findOne({
            participants: { $all: [userId, participantId], $size: 2 },
        }).populate("participants", "name userName avatar");

        if (conversation) {
            return res.json({ conversation, existing: true });
        }

        // Create new conversation
        conversation = await Conversation.create({
            participants: [userId, participantId],
        });

        conversation = await Conversation.findById(conversation._id)
            .populate("participants", "name userName avatar");

        logger.info(`║ ✅ New conversation created between ${userId} and ${participantId}`);
        res.status(201).json({ conversation, existing: false });
    } catch (err) {
        logger.error("Create Conversation Error: " + err.message);
        res.status(500).json({ message: "Server error" });
    }
};

/**
 * PATCH /api/messages/conversations/:conversationId/read
 * Mark all messages in a conversation as read (for the current user).
 */
exports.markAsRead = async (req, res) => {
    try {
        const userId = req.user.id;
        const { conversationId } = req.params;

        // Verify user is part of the conversation
        const conversation = await Conversation.findOne({
            _id: conversationId,
            participants: userId,
        });

        if (!conversation) {
            return res.status(404).json({ message: "Conversation not found" });
        }

        // Mark all messages from the OTHER user as read
        await Message.updateMany(
            {
                conversation: conversationId,
                sender: { $ne: userId },
                read: false,
            },
            { read: true }
        );

        res.json({ message: "Messages marked as read" });
    } catch (err) {
        logger.error("Mark As Read Error: " + err.message);
        res.status(500).json({ message: "Server error" });
    }
};

/**
 * GET /api/messages/users/search?q=query
 * Search users to start a new conversation with.
 */
exports.searchUsers = async (req, res) => {
    try {
        const userId = req.user.id;
        const q = cleanString(req.query.q);

        if (q.length < 2 || q.length > 254) {
            return res.json({ users: [] });
        }

        // Escaped, so the text is matched as typed and not as a pattern
        const pattern = { $regex: escapeRegex(q), $options: "i" };
        const users = await User.find({
            _id: { $ne: userId },
            $or: [
                { name: pattern },
                { userName: pattern },
                // An email only matches when typed in full
                { email: q.toLowerCase() },
            ],
        })
            .select("name userName avatar")
            .limit(10);

        res.json({ users });
    } catch (err) {
        logger.error("Search Users Error: " + err.message);
        res.status(500).json({ message: "Server error" });
    }
};

/**
 * GET /api/messages/unread-count
 * Get total unread message count across all conversations.
 */
exports.getUnreadCount = async (req, res) => {
    try {
        const userId = req.user.id;

        // Get all conversations this user is part of
        const conversations = await Conversation.find({ participants: userId });
        const conversationIds = conversations.map((c) => c._id);

        // Count all unread messages sent by others in those conversations
        const unreadCount = await Message.countDocuments({
            conversation: { $in: conversationIds },
            sender: { $ne: userId },
            read: false,
        });

        res.json({ unreadCount });
    } catch (err) {
        logger.error("Get Unread Count Error: " + err.message);
        res.status(500).json({ message: "Server error" });
    }
};
