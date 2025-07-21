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