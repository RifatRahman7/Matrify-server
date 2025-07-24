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

const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});
async function run() {
    try {
        // Get biodata collection from MongoDB
        const biodataCollection = client.db("matrify").collection("biodata");

        app.get('/biodatas', async (req, res) => {
            const { minAge, maxAge, type, division } = req.query;
            const query = {};

            if (minAge && maxAge) {
                query.age = { $gte: parseInt(minAge), $lte: parseInt(maxAge) };
            }

            if (type) {
                query.biodataType = type;
            }

            if (division) {
                query.permanentDivision = division;
            }

            const biodatas = await biodataCollection.find(query).limit(20).toArray();
            res.send(biodatas);
        });

        const usersCollection = client.db("matrify").collection("users");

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