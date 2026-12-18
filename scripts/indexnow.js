const urls = [
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/es/",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/pt/",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/ja/",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/zh/",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/darkryte-best-recipes.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/demonite-best-recipes.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/magmaite-best-recipes.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/eye-ore-crit-recipes.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/rivalite-best-recipes.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/best-katana-recipes-the-forge.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/best-greatsword-recipes-the-forge.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/best-armor-recipes-the-forge.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/30-percent-trait-threshold-guide.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/all-ores-tier-list-multipliers.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/about.html",
  "https://acfun233333-boop.github.io/roblox-the-forge-calc/privacy.html"
];
fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({
    host: "acfun233333-boop.github.io",
    key: "f4c8a9e2b7d14036958e2a1c6f3b0d94",
    keyLocation: "https://acfun233333-boop.github.io/roblox-the-forge-calc/f4c8a9e2b7d14036958e2a1c6f3b0d94.txt",
    urlList: urls
  })
}).then(r => console.log("roblox-the-forge-calc IndexNow HTTP", r.status));
