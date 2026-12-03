import { eleventyImageTransformPlugin } from "@11ty/eleventy-img";
import markdownItAttrs from 'markdown-it-attrs';
import { feedPlugin } from "@11ty/eleventy-plugin-rss";

const PAGE_SIZE = 10;

function slugifyAuthor(name) {
  return String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function paginateItems(items, pageSize, baseUrl, extra = {}) {
  const sorted = [...items].reverse();
  const totalItems = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const prefix = baseUrl === "/" ? "" : baseUrl.replace(/\/$/, "");

  const urls = Array.from({ length: totalPages }, (_, i) =>
    i === 0 ? baseUrl : `${prefix}/page/${i + 1}/`
  );

  return urls.map((url, i) => ({
    ...extra,
    items: sorted.slice(i * pageSize, (i + 1) * pageSize),
    pageNumber: i + 1,
    totalPages,
    totalItems,
    url,
    previousUrl: i > 0 ? urls[i - 1] : null,
    nextUrl: i < totalPages - 1 ? urls[i + 1] : null,
    pageUrls: urls.map((pageUrl, idx) => ({
      number: idx + 1,
      url: pageUrl,
      isCurrent: idx === i,
    })),
  }));
}

function getAuthorsList(collectionApi, tag = "posts", urlPrefix = "/authors/") {
  const posts = collectionApi.getFilteredByTag(tag);
  const authorMap = new Map();
  const cleanPrefix = urlPrefix.endsWith("/") ? urlPrefix : `${urlPrefix}/`;

  for (const post of posts) {
    const rawAuthor = post.data.author;
    if (!rawAuthor) continue;

    const names = Array.isArray(rawAuthor) ? rawAuthor : [rawAuthor];
    for (const entry of names) {
      const name = String(entry || "").trim();
      if (!name) continue;
      const slug = slugifyAuthor(name);
      if (!slug) continue;

      if (!authorMap.has(slug)) {
        authorMap.set(slug, {
          name,
          slug,
          url: `${cleanPrefix}${slug}/`,
          posts: [],
        });
      }
      authorMap.get(slug).posts.push(post);
    }
  }

  return Array.from(authorMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, "en", { sensitivity: "base" })
  );
}

const CATEGORIES = [
  { tag: "books", label: "Books", heading: "BOOKS_COLLECTION", baseUrl: "/books/" },
  { tag: "films", label: "Films", heading: "FILMS_COLLECTION", baseUrl: "/films/" },
  { tag: "places", label: "Places", heading: "PLACES_COLLECTION", baseUrl: "/places/" },
];

export default function(eleventyConfig) {
  // Passthrough copy for stylesheets, assets, root favicon, and raw images (for OG tags)
  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("src/assets");
  eleventyConfig.addPassthroughCopy({ "src/assets/favicon.ico": "favicon.ico" });
  eleventyConfig.addPassthroughCopy("src/images");

  // setup image processing
  eleventyConfig.addPlugin(eleventyImageTransformPlugin);

  // Date formatting filter for posts
  eleventyConfig.addFilter("postDate", (dateObj) => {
    // If it's a string, parse it
    const date = typeof dateObj === 'string' ? new Date(dateObj) : dateObj;
    return date.toLocaleDateString("en-US", {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC' // Keep date formatting consistent without timezone shifts
    });
  });

  // ISO date filter for Open Graph article:published_time
  eleventyConfig.addFilter("isoDate", (dateObj) => {
    if (!dateObj) return "";
    const date = typeof dateObj === "string" ? new Date(dateObj) : dateObj;
    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
  });

  // Resolve Open Graph image URL from front-matter `image` or first <img> in content
  eleventyConfig.addFilter("ogImageUrl", (content, explicitImage, siteUrl = "") => {
    let rawSrc = explicitImage ? String(explicitImage).trim() : "";

    if (!rawSrc && content) {
      const match = String(content).match(/<img[^>]+src=["']([^"']+)["']/i);
      if (match && match[1] && !match[1].startsWith("data:")) {
        rawSrc = match[1].replace(/&amp;/g, "&").trim();
      }
    }

    if (!rawSrc) return "";
    if (/^https?:\/\//i.test(rawSrc)) return rawSrc;

    const cleanBase = String(siteUrl || "").replace(/\/$/, "");
    const cleanPath = rawSrc.startsWith("/") ? rawSrc : `/${rawSrc}`;
    return `${cleanBase}${cleanPath}`;
  });

  // Author slug filter for links
  eleventyConfig.addFilter("authorSlug", (authorName) => slugifyAuthor(authorName));

  // Paginated collections (10 posts per page)
  eleventyConfig.addCollection("postsPages", (collectionApi) => {
    return paginateItems(collectionApi.getFilteredByTag("posts"), PAGE_SIZE, "/");
  });

  eleventyConfig.addCollection("booksPages", (collectionApi) => {
    return paginateItems(collectionApi.getFilteredByTag("books"), PAGE_SIZE, "/books/");
  });

  eleventyConfig.addCollection("filmsPages", (collectionApi) => {
    return paginateItems(collectionApi.getFilteredByTag("films"), PAGE_SIZE, "/films/");
  });

  eleventyConfig.addCollection("placesPages", (collectionApi) => {
    return paginateItems(collectionApi.getFilteredByTag("places"), PAGE_SIZE, "/places/");
  });

  // Authors directory collection
  eleventyConfig.addCollection("authors", (collectionApi) => {
    return getAuthorsList(collectionApi).map((author) => ({
      name: author.name,
      slug: author.slug,
      url: author.url,
      postCount: author.posts.length,
      latestDate: author.posts.length
        ? author.posts[author.posts.length - 1].date
        : null,
    }));
  });

  // Paginated author pages (10 posts per page per author)
  eleventyConfig.addCollection("authorPages", (collectionApi) => {
    const authors = getAuthorsList(collectionApi);
    const pages = [];
    for (const author of authors) {
      pages.push(
        ...paginateItems(author.posts, PAGE_SIZE, author.url, {
          authorName: author.name,
          authorSlug: author.slug,
          authorUrl: author.url,
        })
      );
    }
    return pages;
  });

  // Per-category author lists (for author filter bars on books, films, places)
  for (const cat of CATEGORIES) {
    eleventyConfig.addCollection(`${cat.tag}Authors`, (collectionApi) => {
      return getAuthorsList(collectionApi, cat.tag, `${cat.baseUrl}author/`).map((author) => ({
        name: author.name,
        slug: author.slug,
        url: author.url,
        postCount: author.posts.length,
      }));
    });
  }

  // Paginated category + author pages (e.g. /books/author/martin/, /films/author/eva/page/2/)
  eleventyConfig.addCollection("categoryAuthorPages", (collectionApi) => {
    const pages = [];
    for (const cat of CATEGORIES) {
      const catPosts = collectionApi.getFilteredByTag(cat.tag);
      const catAuthors = getAuthorsList(collectionApi, cat.tag, `${cat.baseUrl}author/`);
      const filterAuthors = catAuthors.map((a) => ({
        name: a.name,
        slug: a.slug,
        url: a.url,
        postCount: a.posts.length,
      }));

      for (const author of catAuthors) {
        pages.push(
          ...paginateItems(author.posts, PAGE_SIZE, author.url, {
            categoryTag: cat.tag,
            categoryLabel: cat.label,
            categoryHeading: cat.heading,
            categoryUrl: cat.baseUrl,
            categoryTotal: catPosts.length,
            categoryAuthors: filterAuthors,
            authorName: author.name,
            authorSlug: author.slug,
            authorUrl: author.url,
          })
        );
      }
    }
    return pages;
  });

eleventyConfig.amendLibrary("md", (mdLib) => {
    // Enable the attributes plugin
    mdLib.use(markdownItAttrs);

    const defaultImageRender =
      mdLib.renderer.rules.image ||
      function (tokens, idx, options, env, self) {
        return self.renderToken(tokens, idx, options);
      };

    mdLib.renderer.rules.image = function (tokens, idx, options, env, self) {
      const token = tokens[idx];
      
      // Look for a specific class added via markdown-it-attrs
      const classIdx = token.attrIndex("class");
      
      if (classIdx >= 0) {
        const classes = token.attrs[classIdx][1].split(" ");
        
        if (classes.includes("has-wrapper")) {
          // Remove the trigger class so it doesn't pollute the final <img> tag
          token.attrs[classIdx][1] = classes.filter(c => c !== "has-wrapper").join(" ");
          
          // Render the image and wrap it
          const originalImageHtml = defaultImageRender(tokens, idx, options, env, self);
          return `<div class="image-wrapper">${originalImageHtml}</div>`;
        }
      }

      // If no matching class is found, render normally without a <div> wrapper
      return defaultImageRender(tokens, idx, options, env, self);
    };
  });

  // RSS feed please

  eleventyConfig.addPlugin(feedPlugin, {
    type: "rss", // or "rss", "json"
    outputPath: "/feed.xml",
    collection: {
      name: "posts", // iterate over `collections.posts`
      limit: 10,     // 0 means no limit
      sort: "auto",  // or "descending", "ascending"
    },
    metadata: {
      language: "en",
      title: "That's a website!",
      subtitle: "The Whimsical Adventures of two old web surfers",
      base: "https://thatsaweb.site/",
      author: {
        name: "Martin Splitt & Eva Mermingi",
      }
    }
  });

  // just in case you use Windows. I pity the pain.
	eleventyConfig.setChokidarConfig({
		usePolling: true,
		interval: 500,
	});

  // Return configuration options
  return {
    dir: {
      input: "src",
      output: "_site"
    }
  };
}
