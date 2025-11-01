const express = require('express');
const fs = require("fs");
const session = require('express-session');
const path = require("path");
const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));
app.use(session({
    secret: "secret-key",
    saveUninitialized: false,
    resave: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 }
}));

// Helper functions
function readUser() {
    try {
        let data = fs.readFileSync("user.json", "utf-8");
        return JSON.parse(data);
    } catch (error) {
        return [];
    }
}

function WriteUser(users) {
    fs.writeFileSync("user.json", JSON.stringify(users, null, 2));
}

function readBlogs() {
    try {
        let data = fs.readFileSync("blogs.json", "utf-8");
        return JSON.parse(data);
    } catch (error) {
        return [];
    }
}

function writeBlogs(blogs) {
    fs.writeFileSync("blogs.json", JSON.stringify(blogs, null, 2));
}

// Initialize data files
function initializeFiles() {
    const files = [
        { name: 'user.json', content: [] },
        { name: 'blogs.json', content: [] }
    ];

    files.forEach(file => {
        if (!fs.existsSync(file.name)) {
            fs.writeFileSync(file.name, JSON.stringify(file.content, null, 2));
        }
    });

    // Create default admin if no users exist
    const users = readUser();
    if (users.length === 0) {
        const defaultAdmin = {
            id: Date.now(),
            username: "admin",
            password: "admin123",
            role: "admin",
            createdAt: new Date().toISOString(),
            reactions: {} // Initialize reactions object
        };
        users.push(defaultAdmin);
        WriteUser(users);
        console.log("Default admin created - username: admin, password: admin123");
    }
}

// Routes for your existing pages
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/dashboard", (req, res) => {
    if (!req.session.user) {
        return res.redirect("/login");
    }
    
    if (req.session.user.role === 'admin') {
        return res.redirect("/admin");
    }
    
    res.sendFile(path.join(__dirname, "dashboard.html"));
});

app.get("/sign-up", (req, res) => {
    if (req.session.user) {
        return res.redirect("/dashboard");
    }
    res.sendFile(path.join(__dirname, "sign-up.html"));
});

app.get("/login", (req, res) => {
    if (req.session.user) {
        return res.redirect("/dashboard");
    }
    res.sendFile(path.join(__dirname, "login.html"));
});

// --- Authentication routes ---
app.post("/sign-up", (req, res) => {
    let { username, password } = req.body;
    const users = readUser();

    const exist = users.find(user => user.username === username);

    if (exist) {
        return res.status(409).send("User already exists");
    }

    const newUser = {
        id: Date.now(),
        username: username,
        password: password,
        role: "user",
        createdAt: new Date().toISOString(),
        reactions: {} // Initialize reactions for new user
    }

    users.push(newUser);
    WriteUser(users);
    res.redirect("/login");
});

app.post("/login", (req, res) => {
    const { username, password } = req.body;
    const users = readUser();
    const exist = users.find(user => user.username === username && user.password === password);

    if (!exist) {
        return res.status(401).send("Invalid username or password");
    }

    req.session.user = {
        id: exist.id,
        username: exist.username,
        role: exist.role,
        loginTime: new Date().toLocaleString()
    }

    if (exist.role === "admin") {
        return res.redirect("/admin");
    }

    res.redirect("/dashboard");
});

app.get("/logout", (req, res) => {
    req.session.destroy();
    res.redirect("/");
});

// --- User Status API ---
app.get("/api/user-status", (req, res) => {
    if (!req.session.user) {
        return res.json({});
    }
    res.json({
        id: req.session.user.id,
        username: req.session.user.username,
        role: req.session.user.role
    });
});

// --- Blog API routes ---
app.get("/api/my-blogs", (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({ error: "Not authenticated" });
    }
    const blogs = readBlogs();
    
    // Add user's reaction status to each blog
    const users = readUser();
    const currentUser = users.find(user => user.id === req.session.user.id);
    
    const blogsWithUserReactions = blogs.map(blog => {
        const blogWithReaction = { ...blog };
        if (currentUser && currentUser.reactions && currentUser.reactions[blog.id]) {
            blogWithReaction.userReaction = currentUser.reactions[blog.id];
        }
        return blogWithReaction;
    });
    
    res.json(blogsWithUserReactions);
});

// API route for Reader (Public)
app.get("/api/blogs", (req, res) => {
    const blogs = readBlogs();
    
    // If user is logged in, include their reaction status
    if (req.session.user) {
        const users = readUser();
        const currentUser = users.find(user => user.id === req.session.user.id);
        
        const blogsWithUserReactions = blogs.map(blog => {
            const blogWithReaction = { ...blog };
            if (currentUser && currentUser.reactions && currentUser.reactions[blog.id]) {
                blogWithReaction.userReaction = currentUser.reactions[blog.id];
            }
            return blogWithReaction;
        });
        
        return res.json(blogsWithUserReactions);
    }
    
    res.json(blogs);
});

app.get("/api/all-blogs", (req, res) => {
    if (!req.session.user || req.session.user.role !== 'admin') {
        return res.status(403).json({ error: "Access denied. Admin required." });
    }
    const blogs = readBlogs();
    res.json(blogs);
});

app.post("/dashboard", (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({ error: "Not authenticated" });
    }

    const { title, content } = req.body;
    if (!title || !content) {
        return res.status(400).json({ error: "Title and content are required" });
    }

    const blogs = readBlogs();
    const newBlog = {
        id: Date.now(),
        title,
        content,
        likes: 0,
        dislikes: 0,
        author: req.session.user.username,
        authorId: req.session.user.id,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };

    blogs.unshift(newBlog);
    writeBlogs(blogs);
    res.json({ success: true, blog: newBlog });
});

// --- Like/Dislike API ---
app.post("/api/blogs/:id/reaction", (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({ error: "Not authenticated" });
    }

    const blogId = parseInt(req.params.id);
    const { reaction } = req.body; // 'like', 'dislike', or 'remove'

    if (!['like', 'dislike', 'remove'].includes(reaction)) {
        return res.status(400).json({ error: "Invalid reaction type" });
    }

    const blogs = readBlogs();
    const users = readUser();

    const blogIndex = blogs.findIndex(blog => blog.id === blogId);
    if (blogIndex === -1) {
        return res.status(404).json({ error: "Blog not found" });
    }

    const userIndex = users.findIndex(user => user.id === req.session.user.id);
    if (userIndex === -1) {
        return res.status(404).json({ error: "User not found" });
    }

    const blog = blogs[blogIndex];
    const user = users[userIndex];

    // Initialize reactions if not exists
    if (!user.reactions) user.reactions = {};
    if (typeof blog.likes !== 'number') blog.likes = 0;
    if (typeof blog.dislikes !== 'number') blog.dislikes = 0;

    const previousReaction = user.reactions[blogId];

    // Remove previous reaction
    if (previousReaction === 'like') {
        blog.likes = Math.max(0, blog.likes - 1);
    } else if (previousReaction === 'dislike') {
        blog.dislikes = Math.max(0, blog.dislikes - 1);
    }

    // Add new reaction
    if (reaction === 'like') {
        blog.likes++;
        user.reactions[blogId] = 'like';
    } else if (reaction === 'dislike') {
        blog.dislikes++;
        user.reactions[blogId] = 'dislike';
    } else if (reaction === 'remove') {
        delete user.reactions[blogId];
    }

    // Save changes
    writeBlogs(blogs);
    WriteUser(users);

    res.json({
        success: true,
        likes: blog.likes,
        dislikes: blog.dislikes,
        userReaction: user.reactions[blogId] || null
    });
});

app.delete("/api/blogs/:id", (req, res) => {
    if (!req.session.user) {
        return res.status(401).json({ error: "Not authenticated" });
    }

    if (req.session.user.role !== 'admin') {
        return res.status(403).json({ error: "Access denied: Only administrators can delete blogs." });
    }

    const blogId = parseInt(req.params.id);
    const blogs = readBlogs();
    const users = readUser();

    const blogIndex = blogs.findIndex(blog => blog.id === blogId);
    if (blogIndex === -1) {
        return res.status(404).json({ error: "Blog not found" });
    }

    // Remove blog reactions from all users
    users.forEach(user => {
        if (user.reactions && user.reactions[blogId]) {
            delete user.reactions[blogId];
        }
    });

    blogs.splice(blogIndex, 1);
    writeBlogs(blogs);
    WriteUser(users);
    
    res.json({ success: true });
});

app.get('/reader', (req, res) => {
    res.sendFile(__dirname + '/reader.html');
});

// --- Admin routes ---
app.get("/admin", (req, res) => {
    if (!req.session.user) {
        return res.redirect("/login");
    }
    
    if (req.session.user.role !== 'admin') {
        return res.redirect("/dashboard");
    }
    
    res.sendFile(path.join(__dirname, "admin.html"));
});

app.get("/api/users", (req, res) => {
    if (!req.session.user || req.session.user.role !== 'admin') {
        return res.status(403).json({ error: "Access denied" });
    }

    const users = readUser().map(user => ({
        id: user.id,
        username: user.username,
        role: user.role,
        createdAt: user.createdAt,
        reactions: user.reactions || {}
    }));
    res.json(users);
});

app.delete("/api/users/:id", (req, res) => {
    if (!req.session.user || req.session.user.role !== 'admin') {
        return res.status(403).json({ error: "Access denied" });
    }

    const userId = parseInt(req.params.id);
    const users = readUser();

    if (userId === req.session.user.id) {
        return res.status(400).json({ error: "Cannot delete your own account" });
    }

    const userIndex = users.findIndex(user => user.id === userId);
    if (userIndex === -1) {
        return res.status(404).json({ error: "User not found" });
    }

    users.splice(userIndex, 1);
    WriteUser(users);

    const blogs = readBlogs();
    const updatedBlogs = blogs.filter(blog => blog.authorId !== userId);
    writeBlogs(updatedBlogs);

    res.json({ success: true });
});

app.listen(3000, (err) => {
    if (err) {
        console.log(err);
    } else {
        console.log("Server connected on port 3000");
        initializeFiles();
    }
});