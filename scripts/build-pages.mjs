import { cp, mkdir, rm } from "node:fs/promises";

const projectRoot = new URL("../", import.meta.url);
const outputDirectory = new URL("../dist/", import.meta.url);
const staticFiles = ["index.html", "styles.css", "favicon.svg", "_headers", "_routes.json"];
const staticDirectories = ["assets", "src"];

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

await Promise.all([
  ...staticFiles.map((file) => cp(new URL(file, projectRoot), new URL(file, outputDirectory))),
  ...staticDirectories.map((directory) => cp(
    new URL(`${directory}/`, projectRoot),
    new URL(`${directory}/`, outputDirectory),
    { recursive: true },
  )),
]);

console.log("Cloudflare Pages assets built in dist/");
