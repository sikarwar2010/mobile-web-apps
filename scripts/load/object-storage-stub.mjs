/** Accepts S3 uploads and throws the bytes away, so upload tests measure the API and not a disk. Local use only. */
import { createServer } from "node:http"
const port = Number(process.env.PERF_STORAGE_PORT ?? 6392)
createServer((req, res) => {
  req.resume()
  req.on("end", () => res.writeHead(200, { etag: '"perf"' }).end())
}).listen(port, "127.0.0.1", () => console.log(`object storage stub on ${port}`))
