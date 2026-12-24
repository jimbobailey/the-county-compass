// Admin button "Save Online Pictures to GitHub":
// finds every business and ad whose picture is still stored only on Netlify,
// saves those pictures into images/businesses and images/ads in the GitHub
// project, and points the listings at the saved files.

const { getStore } = require("@netlify/blobs");
const { isAdminRequest, unauthorizedResponse } = require("./_admin-auth");
const { savePicturesToGitHub, isOnlinePicture } = require("./_github-images");

const STORE_NAME = "county-compass-data";

exports.default = async function handler(request) {
  const headers = { "Content-Type": "application/json" };

  if (!isAdminRequest(request)) {
    return unauthorizedResponse(headers);
  }

  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), { status: 405, headers });
  }

  const store = getStore({ name: STORE_NAME, consistency: "strong" });
  const businesses = await store.get("businesses", { type: "json" }) || [];
  const ads = await store.get("ads", { type: "json" }) || [];

  const pictures = [];
  businesses.forEach(function(item) {
    if (isOnlinePicture(item.image)) {
      pictures.push({ url: item.image, folder: "businesses", name: item.name });
    }
  });
  ads.forEach(function(item) {
    if (isOnlinePicture(item.image)) {
      pictures.push({ url: item.image + "&copy=ad", folder: "ads", name: item.title });
    }
  });

  if (!pictures.length) {
    return new Response(JSON.stringify({ success: true, count: 0, files: [] }), { status: 200, headers });
  }

  const result = await savePicturesToGitHub(pictures, "Save online pictures to the project");

  if (result.error) {
    return new Response(JSON.stringify({ error: result.error }), { status: 500, headers });
  }

  let changedBusinesses = false;
  businesses.forEach(function(item) {
    const path = result.saved[item.image];
    if (path) { item.image = path; changedBusinesses = true; }
  });

  let changedAds = false;
  ads.forEach(function(item) {
    const path = result.saved[item.image + "&copy=ad"];
    if (path) { item.image = path; changedAds = true; }
  });

  if (changedBusinesses) await store.setJSON("businesses", businesses);
  if (changedAds) await store.setJSON("ads", ads);

  const files = Object.values(result.saved);
  return new Response(JSON.stringify({ success: true, count: files.length, files: files }), { status: 200, headers });
};
