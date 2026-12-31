/**
 * MyST transform: keep HTML comments (`<!-- ... -->`) out of the rendered book.
 *
 * Up to mystmd 1.10 an HTML comment in the Markdown source became a MyST
 * `comment` node, which every renderer skips. Newer mystmd releases leave it
 * as an `html` node whose value is the comment itself, and the book theme
 * then prints that value as literal text in the page.
 *
 * This restores the old behaviour: an `html` node that holds nothing but
 * comments is turned back into a `comment` node. It is safe to run before or
 * after MyST's own HTML handling, and does nothing if MyST already produced
 * `comment` nodes.
 */

const ONLY_COMMENTS = /^(?:\s*<!--[\s\S]*?-->\s*)+$/;
const COMMENT = /<!--([\s\S]*?)-->/g;

function walk(node, fn) {
  fn(node);
  if (node.children) node.children.forEach((child) => walk(child, fn));
}

const htmlCommentsTransform = {
  name: 'html-comments',
  doc: 'Turn html nodes that only contain <!-- comments --> into comment nodes so they are not rendered.',
  stage: 'document',
  plugin: () => (tree) => {
    walk(tree, (node) => {
      if (node.type !== 'html' || typeof node.value !== 'string') return;
      if (!ONLY_COMMENTS.test(node.value)) return;
      node.type = 'comment';
      node.value = [...node.value.matchAll(COMMENT)].map((m) => m[1]).join('\n');
    });
  },
};

export default {
  name: 'HTML comments',
  transforms: [htmlCommentsTransform],
};
