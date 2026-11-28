require('dotenv').config()
const express = require('express')
const cors = require('cors')
const path = require('node:path')
const connectDatabase = require('./config/db')
const apiRoutes = require('./Routes/routes')
const errorHandler = require('./Middlewares/errorHandler')

const app = express()
const port = Number(process.env.PORT) || 5000

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }))
app.use(express.json())
app.use('/uploads', express.static(path.join(__dirname, 'uploads')))
app.use('/api', apiRoutes)
app.use((_request, response) => response.status(404).json({ message: 'Route not found' }))
app.use(errorHandler)

async function startServer() {
  if (process.env.MONGODB_URI) await connectDatabase(process.env.MONGODB_URI)
  else console.warn('MONGODB_URI is not set; starting without a database connection.')

  app.listen(port, () => console.log(`FindMyStay API listening on port ${port}`))
}

startServer().catch((error) => {
  console.error('Unable to start FindMyStay API:', error.message)
  process.exit(1)
})
