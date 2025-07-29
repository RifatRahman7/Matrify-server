require('dotenv').config()
const express = require('express');
const { MongoClient, ServerApiVersion } = require('mongodb');
const cors = require('cors');
const app = express();
const port = process.env.PORT || 3000;
const { ObjectId } = require('mongodb');
app.use(cors());
app.use(express.json());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.gle9ffl.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});
// var admin = require("firebase-admin");

// const serviceAccount = require("./Service_Key.json");

// admin.initializeApp({
//     credential: admin.credential.cert(serviceAccount)
// });

// verifyFirebase

// const verifyFirebase = async (req, res, next) => {
//     const authHeader = req.headers?.authorization;
//     if (!authHeader || !authHeader?.startsWith("Bearer ")) {
//         return res.status(401).json({ message: "Unauthorized: No token provided" });
//     }

//     const idToken = authHeader.split(" ")[1];

//     try {
//         const decodedToken = await admin.auth().verifyIdToken(idToken);
//         req.firebaseUser = decodedToken;
//         next();
//     } catch (error) {
//         return res.status(401).json({ message: "Unauthorized: Invalid token" });
//     }
// };

// module.exports = verifyFirebase;
async function run() {
    try {

        const biodataCollection = client.db("matrify").collection("biodata");
        const usersCollection = client.db("matrify").collection("users");

        app.post("/create-payment-intent", async (req, res) => {
            const { amount } = req.body;
            const paymentIntent = await stripe.paymentIntents.create({
                amount,
                currency: "usd",
                payment_method_types: ["card"],
            });
            res.send(paymentIntent.client_secret);
        });

        app.get('/biodatas', async (req, res) => {
            try {
                const { minAge, maxAge, type, division } = req.query;
                const filter = {};

                if (type) filter.biodataType = type;
                if (division) filter.permanentDivision = division;
                if (minAge || maxAge) {
                    filter.age = {};
                    if (minAge) filter.age.$gte = Number(minAge);
                    if (maxAge) filter.age.$lte = Number(maxAge);
                    if (Object.keys(filter.age).length === 0) delete filter.age;
                }

                const biodatas = await biodataCollection.find(filter).toArray();
                res.send(biodatas);
                console.log(biodatas.length, "biodatas found with filters:", filter);
            } catch (err) {
                console.error("Failed to fetch biodatas", err);
                res.status(500).send({ message: "Failed to fetch biodatas" });
            }
        });

        // Create or update user on registration/login
        app.post('/users', async (req, res) => {
            const { name, email, photoURL } = req.body;
            if (!email) return res.status(400).send({ message: "Email is required" });

            const existing = await usersCollection.findOne({ email });
            if (existing) {
                await usersCollection.updateOne(
                    { email },
                    { $set: { name, photoURL } }
                );
                return res.send({ message: "User updated", user: { ...existing, name, photoURL } });
            } else {
                // Create new user with role:user
                const newUser = { name, email, photoURL, role: "user" };
                await usersCollection.insertOne(newUser);
                return res.send({ message: "User created", user: newUser });
            }
        });

        app.get('/users/:email', async (req, res) => {
            const email = req.params.email;
            const user = await usersCollection.findOne({ email });
            if (!user) return res.status(404).send({ message: "User not found" });
            res.send(user);
        });

        // POST /biodatas - Create or update a biodata
        app.post('/biodatas', async (req, res) => {
            const data = req.body;
            if (!data.contactEmail) {
                return res.status(400).send({ message: "Contact email is required" });
            }

            // Check if biodata already exists for this email
            const existing = await biodataCollection.findOne({ contactEmail: data.contactEmail });

            if (existing) {
                // Update existing biodata
                await biodataCollection.updateOne(
                    { contactEmail: data.contactEmail },
                    { $set: data }
                );
                return res.send({ message: "Biodata updated successfully" });
            } else {
                // Find the last biodataId
                const last = await biodataCollection.find().sort({ biodataId: -1 }).limit(1).toArray();
                const newId = last.length > 0 ? last[0].biodataId + 1 : 1;
                data.biodataId = newId;
                await biodataCollection.insertOne(data);
                return res.send({ message: "Biodata created successfully", biodataId: newId });
            }
        });

        // Manage user roles
        // Get all users
        app.get('/users', async (req, res) => {
            const users = await usersCollection.find().toArray();
            res.send(users);
        });

        // Make admin
        app.patch('/users/admin/:email', async (req, res) => {
            const email = req.params.email;
            await usersCollection.updateOne({ email }, { $set: { role: "admin" } });
            res.send({ message: "User promoted to admin" });
        });

        // Get all biodatas for admin

        app.get('/biodatas/:biodataId', async (req, res) => {
            const biodataId = Number(req.params.biodataId);
            const biodata = await biodataCollection.findOne({ biodataId });
            if (!biodata) return res.status(404).send({ message: "Biodata not found" });
            res.send(biodata);
        });

        // Get a user's biodata by email
        app.get('/biodatas/email/:email', async (req, res) => {
            try {
                const email = req.params.email;
                const biodata = await biodataCollection.findOne({ contactEmail: email });
                if (!biodata) {
                    return res.status(404).send({ message: "No biodata found" });
                }
                res.send(biodata);
            } catch (err) {
                res.status(500).send({ message: "Failed to fetch biodata" });
            }
        });
        // Approve premium request for a biodata
        app.patch('/premium-requests/approve/:biodataId', async (req, res) => {
            const biodataId = Number(req.params.biodataId);
            const biodataCollection = client.db("matrify").collection("biodata");
            const usersCollection = client.db("matrify").collection("users");

            // Update biodata
            const biodata = await biodataCollection.findOneAndUpdate(
                { biodataId },
                { $set: { isPremium: true, premiumRequest: false } },
                { returnDocument: "after" }
            );

            // Also update user (if found)
            if (biodata.value && biodata.value.contactEmail) {
                await usersCollection.updateOne(
                    { email: biodata.value.contactEmail },
                    { $set: { isPremium: true } }
                );
            }

            res.send({ message: "Biodata and user are now premium" });
        });

        // Add to favourites
        app.post('/favourites',async (req, res) => {
            const { userEmail, biodataId } = req.body;
            if (!userEmail || !biodataId) return res.status(400).send({ message: "Missing data" });
            await client.db("matrify").collection("favourites").updateOne(
                { userEmail, biodataId },
                { $set: { userEmail, biodataId } },
                { upsert: true }
            );
            res.send({ message: "Added to favourites" });
        });

        // POST /contact-requests
        app.post('/contact-requests', async (req, res) => {
            const { biodataId, userEmail, status } = req.body;
            await client.db("matrify").collection("contactRequests").insertOne({
                biodataId,
                userEmail,
                status: status || "pending",
            });
            res.send({ message: "Contact request created" });
        });

        // Get all contact requests for a user
        app.get('/contact-requests/:userEmail', async (req, res) => {
            const userEmail = req.params.userEmail;
            const requests = await client.db("matrify").collection("contactRequests").find({ userEmail }).toArray();
            const biodataIds = requests.map(r => Number(r.biodataId)); // Make sure it's a number

            // Get all biodata info for these biodataIds
            const biodatas = await client.db("matrify").collection("biodata").find({ biodataId: { $in: biodataIds } }).toArray();

            // Merge biodata info into each request
            const merged = requests.map(r => {
                const biodata = biodatas.find(b => b.biodataId === Number(r.biodataId));
                return {
                    ...r,
                    name: biodata?.name,
                    mobile: biodata?.mobile,
                    contactEmail: biodata?.contactEmail,
                };
            });

            res.send(merged);
        });

        // Delete a contact request
        app.delete('/contact-requests/:id', async (req, res) => {
            const id = req.params.id;
            await client.db("matrify").collection("contactRequests").deleteOne({ _id: new ObjectId(id) });
            res.send({ message: "Deleted" });
        });

        // Get all favourites for a user
        app.get('/favourites/:userEmail', async (req, res) => {
            const userEmail = req.params.userEmail;
            // Join with biodata info
            const favs = await client.db("matrify").collection("favourites").find({ userEmail }).toArray();
            const biodataIds = favs.map(f => f.biodataId);
            const biodatas = await client.db("matrify").collection("biodata").find({ biodataId: { $in: biodataIds } }).toArray();
            // Merge info
            const merged = favs.map(f => ({
                ...f,
                ...(biodatas.find(b => b.biodataId === f.biodataId) || {})
            }));
            res.send(merged);
        });

        // Delete a favourite
        app.delete('/favourites/:userEmail/:biodataId', async (req, res) => {
            const { userEmail, biodataId } = req.params;
            await client.db("matrify").collection("favourites").deleteOne({ userEmail, biodataId: Number(biodataId) });
            res.send({ message: "Deleted" });
        });
        // Admin stats endpoint
        app.get('/admin/stats', async (req, res) => {
            const biodataCollection = client.db("matrify").collection("biodata");
            const contactRequestsCollection = client.db("matrify").collection("contactRequests");
            const marriages = await client.db("matrify").collection("successStories").countDocuments();

            const totalBiodata = await biodataCollection.countDocuments();
            const maleBiodata = await biodataCollection.countDocuments({ biodataType: "Male" });
            const femaleBiodata = await biodataCollection.countDocuments({ biodataType: "Female" });
            const premiumBiodata = await biodataCollection.countDocuments({ isPremium: true });
            const totalRevenue = await contactRequestsCollection.countDocuments({ status: "approved" }) * 5;

            res.send({
                totalBiodata,
                maleBiodata,
                femaleBiodata,
                premiumBiodata,
                totalRevenue,
                marriages
            });
        });

        // Make user premium
        app.patch('/users/premium/:email', async (req, res) => {
            const email = req.params.email;
            await client.db("matrify").collection("users").updateOne(
                { email },
                { $set: { isPremium: true } }
            );
            res.send({ message: "User promoted to premium" });
        });
        // Search users by name (case-insensitive)
        app.get('/users/search/:name', async (req, res) => {
            const name = req.params.name;
            const users = await client.db("matrify").collection("users")
                .find({ name: { $regex: name, $options: "i" } })
                .toArray();
            res.send(users);
        });
        // Get all biodatas with pending premium requests
        app.get('/premium-requests', async (req, res) => {
            const biodataCollection = client.db("matrify").collection("biodata");
            const requests = await biodataCollection.find({ premiumRequest: true, isPremium: { $ne: true } }).toArray();
            console.log(`Found ${requests.length} premium requests`);
            res.send(requests);
        });

        // Approve premium request for a biodata
        app.patch('/premium-requests/approve/:biodataId', async (req, res) => {
            const biodataId = Number(req.params.biodataId);
            const biodataCollection = client.db("matrify").collection("biodata");
            const usersCollection = client.db("matrify").collection("users");

            // Update biodata
            const biodata = await biodataCollection.findOneAndUpdate(
                { biodataId },
                { $set: { isPremium: true, premiumRequest: false } },
                { returnDocument: "after" }
            );

            // Also update user (if found)
            if (biodata.value && biodata.value.contactEmail) {
                await usersCollection.updateOne(
                    { email: biodata.value.contactEmail },
                    { $set: { isPremium: true } }
                );
            };

            res.send({ message: "Biodata and user are now premium" });
        });
        app.patch('/biodatas/request-premium/:biodataId', async (req, res) => {
            const biodataId = Number(req.params.biodataId);
            const biodataCollection = client.db("matrify").collection("biodata");
            await biodataCollection.updateOne(
                { biodataId },
                { $set: { premiumRequest: true } }
            );
            res.send({ message: "Premium request sent" });
        });
        // Get all pending contact requests (for admin)
        app.get('/admin/contact-requests', async (req, res) => {
            const contactRequestsCollection = client.db("matrify").collection("contactRequests");
            const biodataCollection = client.db("matrify").collection("biodata");

            // Get all pending requests
            const requests = await contactRequestsCollection.find({ status: "pending" }).toArray();
            const biodataIds = requests.map(r => Number(r.biodataId));
            const biodatas = await biodataCollection.find({ biodataId: { $in: biodataIds } }).toArray();

            // Merge biodata info into each request
            const merged = requests.map(r => {
                const biodata = biodatas.find(b => b.biodataId === Number(r.biodataId));
                return {
                    ...r,
                    name: biodata?.name,
                    contactEmail: biodata?.contactEmail,
                };
            });
            // Approve a contact request
            app.patch('/admin/contact-requests/approve/:id', async (req, res) => {
                const id = req.params.id;
                const contactRequestsCollection = client.db("matrify").collection("contactRequests");
                await contactRequestsCollection.updateOne(
                    { _id: new ObjectId(id) },
                    { $set: { status: "approved" } }
                );
                res.send({ message: "Contact request approved" });
            });

            res.send(merged);
        });
        // Get all approved contact requests (for admin)
        app.get('/admin/contact-requests/approved', async (req, res) => {
            const contactRequestsCollection = client.db("matrify").collection("contactRequests");
            const biodataCollection = client.db("matrify").collection("biodata");

            // Get all approved requests
            const requests = await contactRequestsCollection.find({ status: "approved" }).toArray();
            const biodataIds = requests.map(r => Number(r.biodataId));
            const biodatas = await biodataCollection.find({ biodataId: { $in: biodataIds } }).toArray();

            // Merge biodata info into each request
            const merged = requests.map(r => {
                const biodata = biodatas.find(b => b.biodataId === Number(r.biodataId));
                return {
                    ...r,
                    name: biodata?.name,
                    contactEmail: biodata?.contactEmail,
                };
            });

            res.send(merged);
        });
        // Get all approved premium biodatas
        app.get('/premium-approved', async (req, res) => {
            const biodataCollection = client.db("matrify").collection("biodata");
            const approved = await biodataCollection.find({ isPremium: true }).toArray();
            res.send(approved);
        });
        // Get all users with their biodata info
        app.get('/users/with-biodata', async (req, res) => {
            const users = await client.db("matrify").collection("users").find().toArray();
            const emails = users.map(u => u.email);
            const biodatas = await client.db("matrify").collection("biodata").find({ contactEmail: { $in: emails } }).toArray();
            const merged = users.map(u => ({
                ...u,
                biodata: biodatas.find(b => b.contactEmail === u.email) || null
            }));
            res.send(merged);
        });

        // Server-side search with biodata info
        app.get('/users/search-with-biodata/:name', async (req, res) => {
            const name = req.params.name;
            const users = await client.db("matrify").collection("users")
                .find({ name: { $regex: name, $options: "i" } })
                .toArray();
            const emails = users.map(u => u.email);
            const biodatas = await client.db("matrify").collection("biodata").find({ contactEmail: { $in: emails } }).toArray();
            const merged = users.map(u => ({
                ...u,
                biodata: biodatas.find(b => b.contactEmail === u.email) || null
            }));
            res.send(merged);
        });
        // POST /success-stories
        app.post('/success-stories', async (req, res) => {
            const {
                selfBiodataId,
                partnerBiodataId,
                coupleImage,
                marriageDate,
                reviewStar,
                successText,
                userEmail
            } = req.body;

            if (!selfBiodataId || !partnerBiodataId || !coupleImage || !marriageDate || !reviewStar || !successText) {
                return res.status(400).send({ message: "All fields are required" });
            }

            await client.db("matrify").collection("successStories").insertOne({
                selfBiodataId: Number(selfBiodataId),
                partnerBiodataId: Number(partnerBiodataId),
                coupleImage,
                marriageDate,
                reviewStar: Number(reviewStar),
                successText,
                userEmail,
                createdAt: new Date()
            });

            res.send({ message: "Success story submitted" });
        });
        // GET all success stories
        app.get('/success-stories', async (req, res) => {
            const stories = await client.db("matrify").collection("successStories").find().toArray();
            res.send(stories);
        });
        // pagination 
        // app.get('/biodatas', async (req, res) => {
        //     const { minAge, maxAge, type, division, page = 1, limit = 6 } = req.query;
        //     const filter = {};

        //     if (type) filter.biodataType = type;
        //     if (division) filter.permanentDivision = division;
        //     if (minAge || maxAge) {
        //         filter.age = {};
        //         if (minAge) filter.age.$gte = Number(minAge);
        //         if (maxAge) filter.age.$lte = Number(maxAge);
        //         if (Object.keys(filter.age).length === 0) delete filter.age;
        //     }

        //     const skip = (Number(page) - 1) * Number(limit);
        //     const total = await client.db("matrify").collection("biodata").countDocuments(filter);
        //     const biodatas = await client.db("matrify").collection("biodata")
        //         .find(filter)
        //         .skip(skip)
        //         .limit(Number(limit))
        //         .toArray();

        //     res.send({ biodatas, total });
        // });


        await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You are successfully connected to MongoDB!");
    } finally {
        //await client.close();
    }
}
run().catch(console.dir);

app.get('/', (req, res) => {
    res.send('Matrify server is working perfectly!');
});

app.listen(port, () => {
    console.log(`Matrify server is running on port ${port}`);
});