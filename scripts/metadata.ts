const site = 'https://klikeraj.com';
const website = {
  '@type': 'WebSite',
  '@id': site + '/#website',
  name: 'Klikeraj',
  url: site + '/',
  inLanguage: ['en', 'hr'],
};

// Use the public HTML as the source for cards and machine-readable descriptions.
export function metadata(path: string, html: string) {
  const url = site + path;
  const hr = path.startsWith('/hr/');
  const english = hr ? path.slice(3) : path;
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1]?.trim();
  const description = html.match(/name="description"\s+content="([^"]+)"/)?.[1];
  if (
    !title ||
    !description ||
    !html.replace(/\s+/g, ' ').includes('rel="canonical" href="' + url + '"')
  )
    throw Error('Missing metadata for ' + path);
  const tags = [
    '<link rel="alternate" type="text/markdown" href="' + url + 'index.md">',
    '<link rel="alternate" hreflang="x-default" href="' + site + english + '">',
    '<meta property="og:site_name" content="Klikeraj">',
    '<meta property="og:locale" content="' + (hr ? 'hr_HR' : 'en_US') + '">',
    '<meta name="robots" content="index,follow,max-image-preview:large">',
  ];
  if (!html.includes('property="og:title"'))
    tags.push(
      '<meta property="og:title" content="' + title + '">',
      '<meta property="og:description" content="' + description + '">',
      '<meta property="og:url" content="' + url + '">',
      '<meta property="og:type" content="website">',
      '<meta property="og:image" content="' + site + '/social.png">',
      '<meta name="twitter:card" content="summary_large_image">',
    );
  const page = {
    '@type':
      english === '/' || english === '/inventory-tracker/'
        ? 'WebApplication'
        : 'WebPage',
    '@id': url + '#page',
    name: english === '/' ? 'Klikeraj' : title,
    url,
    description,
    inLanguage: hr ? 'hr' : 'en',
    isPartOf: {'@id': website['@id']},
    ...(english === '/' || english === '/inventory-tracker/'
      ? {
          applicationCategory:
            english === '/' ? 'UtilitiesApplication' : 'BusinessApplication',
          operatingSystem: 'Any',
          offers: {'@type': 'Offer', price: '0', priceCurrency: 'EUR'},
        }
      : {}),
  };
  tags.push(
    '<script type="application/ld+json">' +
      JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [website, page],
      }).replaceAll('<', '\\u003c') +
      '</script>',
  );
  return html.replace('</head>', tags.join('\n') + '\n</head>');
}
