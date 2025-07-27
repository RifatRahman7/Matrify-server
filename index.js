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
//console.log(process.env.DB_USER, process.env.DB_PASS);
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});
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
                    // Remove filter.age if both minAge and maxAge are empty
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

        // Make premium
        // app.patch('/users/premium/:email', async (req, res) => {
        //     const email = req.params.email;
        //     await usersCollection.updateOne({ email }, { $set: { isPremium: true } });
        //     res.send({ message: "User promoted to premium" });
        // });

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
        // Add to favourites
        app.post('/favourites', async (req, res) => {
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
            res.send(requests);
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