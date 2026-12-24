// Saves pictures that people upload with their submission into the
// GitHub project (images/businesses and images/ads), so they end up in the
// site folder on the PC after a GitHub Desktop "Pull origin".
//
// Needs one Netlify environment variable: GITHUB_TOKEN
// (a GitHub token with "Contents: Read and write" on this project).
// Optional: GITHUB_REPO (default jimbobailey/the-county-compass), GITHUB_BRANCH (default main).
//
// If anything goes wrong, the picture simply stays on Netlify like before,
// so approving a listing never fails because of this.

const { getStore } = require("@netlify/blobs");

const IMAGE_STORE_NAME = "county-compass-submission-images";
const KEY_PATTERN = /^(?:businesses|ads)\/submission-[0-9]+\.webp$/;

function repoName() {
  return process.env.GITHUB_REPO || "jimbobailey/the-county-compass";
}

function branchName() {
  return process.env.GITHUB_BRANCH || "main";
}

function isOnlinePicture(url) {
  return typeof url === "string" && url.indexOf("submission-image?id=") !== -1;
}

function blobKeyFromUrl(url) {
  try {
    const key = new URL(url, "https://thecountycompass.com").searchParams.get("id") || "";
    return KEY_PATTERN.test(key) ? key : "";
  } catch (error) {
    return "";
  }
}

function makeFileName(name) {
  const slug = String(name || "listing")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return slug || "listing";
}

function extensionFor(contentType) {
  if (contentType === "image/png") return ".png";
  if (contentType === "image/jpeg") return ".jpg";
  return ".webp";
}

async function github(path, options) {
  const response = await fetch("https://api.github.com/repos/" + repoName() + path, {
    method: (options && options.method) || "GET",
    headers: {
      "Authorization": "Bearer " + process.env.GITHUB_TOKEN,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "county-compass-site"
    },
    body: options && options.body ? JSON.stringify(options.body) : undefined
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error("GitHub " + response.status + ": " + text.slice(0, 200));
  }
  return response.json();
}

// pictures: [{ url, folder: "businesses" | "ads", name }]
// Returns { saved: { [url]: "images/<folder>/<file>" }, error }
async function savePicturesToGitHub(pictures, message) {
  const result = { saved: {}, error: "" };

  if (!process.env.GITHUB_TOKEN) {
    result.error = "GITHUB_TOKEN is not set in Netlify.";
    return result;
  }

  try {
    const imageStore = getStore(IMAGE_STORE_NAME);
    const branch = branchName();

    const ref = await github("/git/ref/heads/" + branch);
    const parentSha = ref.object.sha;
    const parentCommit = await github("/git/commits/" + parentSha);
    const tree = await github("/git/trees/" + parentCommit.tree.sha + "?recursive=1");
    const takenPaths = new Set((tree.tree || []).map(function(item) { return item.path.toLowerCase(); }));

    const newTreeItems = [];

    for (const picture of pictures) {
      if (result.saved[picture.url]) continue;

      const key = blobKeyFromUrl(picture.url);
      if (!key) continue;

      const stored = await imageStore.getWithMetadata(key, { type: "arrayBuffer" });
      if (!stored || !stored.data) continue;

      const ext = extensionFor(stored.metadata && stored.metadata.contentType);
      const base = makeFileName(picture.name);
      let path = "images/" + picture.folder + "/" + base + ext;
      let number = 2;
      while (takenPaths.has(path.toLowerCase())) {
        path = "images/" + picture.folder + "/" + base + "-" + number + ext;
        number++;
      }
      takenPaths.add(path.toLowerCase());

      const blob = await github("/git/blobs", {
        method: "POST",
        body: { content: Buffer.from(stored.data).toString("base64"), encoding: "base64" }
      });

      newTreeItems.push({ path: path, mode: "100644", type: "blob", sha: blob.sha });
      result.saved[picture.url] = path;
    }

    if (!newTreeItems.length) return result;

    const newTree = await github("/git/trees", {
      method: "POST",
      body: { base_tree: parentCommit.tree.sha, tree: newTreeItems }
    });

    const commit = await github("/git/commits", {
      method: "POST",
      body: { message: message || "Save submitted pictures", tree: newTree.sha, parents: [parentSha] }
    });

    await github("/git/refs/heads/" + branch, {
      method: "PATCH",
      body: { sha: commit.sha }
    });
  } catch (error) {
    result.saved = {};
    result.error = error.message;
  }

  return result;
}

module.exports = { savePicturesToGitHub, isOnlinePicture };
