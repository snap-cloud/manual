const imgRole = {
  name: 'inline',
  doc: 'Inline image with optional CSS class, width, height, and title.',
  body: {
    type: String,
    doc: 'The image URL or path.',
    required: true,
  },
  options: {
    alt: { type: String, doc: 'Alt text for accessibility.', required: false },
    class: { type: String, doc: 'CSS class(es).' },
    width: { type: String, doc: 'Display width, e.g. 1.5in, 200px or 50%. Overrides the automatic size.' },
    height: { type: String, doc: 'CSS height.' },
    scale: { type: String, doc: 'Multiplier applied to the automatic size, e.g. 0.8.' },
    title: { type: String, doc: 'Tooltip / title attribute.' },
    role: { type: String, doc: 'Role for accessibility.', required: false },
  },
  run(data) {
    const { alt, class: className, width, height, scale, title, role } = data.options ?? {};
    return [
      {
        type: 'image',
        url: data.body.trim(),
        alt: alt,
        class: `image-inline ${className ? className : ''}`,
        width,
        height,
        scale,
        title,
        role: role || undefined,
      },
    ];
  },
};

// Block image role — same shape as `inline`, but defaults to *no* class
// (so it is laid out as a centered block). Images are sized
// automatically by the image-sizing plugin; MyST doesn't parse the
// `![alt](url){width=...}` shortcut on images, so authors use the role
// options to override that default per-image:
//
//     {img alt="..." width="1.5in"}`./path/to/img.png`
//     {img alt="..." width="40%"}`./path/to/img.png`
//     {img alt="..." scale="0.8"}`./path/to/img.png`
//
// See docs/images.md.
const blockImgRole = {
  name: 'img',
  doc: 'Block image with optional CSS class, width, height, and title.',
  body: {
    type: String,
    doc: 'The image URL or path.',
    required: true,
  },
  options: {
    alt: { type: String, doc: 'Alt text for accessibility.', required: false },
    class: { type: String, doc: 'CSS class(es).' },
    width: { type: String, doc: 'Display width, e.g. 1.5in, 200px or 50%. Overrides the automatic size.' },
    height: { type: String, doc: 'CSS height.' },
    scale: { type: String, doc: 'Multiplier applied to the automatic size, e.g. 0.8.' },
    title: { type: String, doc: 'Tooltip / title attribute.' },
  },
  run(data) {
    const { alt, class: className, width, height, scale, title } = data.options ?? {};
    return [
      {
        type: 'image',
        url: data.body.trim(),
        alt,
        class: className,
        width,
        height,
        scale,
        title,
        align: 'center',
      },
    ];
  },
};

const plugin = {
  name: 'Snap image roles',
  roles: [imgRole, blockImgRole],
};

export default plugin;
