// Side panel content for each tab. Tools are names only for now.
export const panels = {
  edit: {
    title: 'Edit',
    foot: 'Edit text, images, pages, and more.',
    sections: [
      {
        title: 'Modify page',
        type: 'icons',
        items: [
          { name: 'Rotate page', icon: 'rotate' },
          { name: 'Insert pages', icon: 'insertPage' },
          { name: 'Delete pages', icon: 'trash' },
          { name: 'Extract pages', icon: 'extract' },
        ],
      },
      { type: 'list', items: [{ name: 'Organize pages', icon: 'organize' }] },
      {
        title: 'Add content',
        type: 'list',
        more: true,
        items: [
          { name: 'Text', icon: 'text' },
          { name: 'Image', icon: 'image' },
          { name: 'Header and footer', icon: 'headerFooter', menu: true },
          { name: 'Watermark', icon: 'watermark', menu: true },
          { name: 'Link', icon: 'link', menu: true },
        ],
      },
    ],
  },
  all: {
    title: 'All tools',
    foot: 'Every tool in one place.',
    sections: [
      {
        type: 'grid',
        items: [
          { name: 'Edit a PDF', icon: 'text' },
          { name: 'Export a PDF', icon: 'convert' },
          { name: 'Create a PDF', icon: 'file' },
          { name: 'Combine files', icon: 'combine' },
          { name: 'Organize pages', icon: 'organize' },
          { name: 'Compress a PDF', icon: 'compress' },
          { name: 'Fill & Sign', icon: 'sign' },
          { name: 'Request e-signatures', icon: 'send' },
          { name: 'Add comments', icon: 'comment' },
          { name: 'Scan & OCR', icon: 'scan' },
          { name: 'Protect a PDF', icon: 'protect' },
          { name: 'Prepare a form', icon: 'form' },
        ],
      },
    ],
  },
  convert: {
    title: 'Convert',
    foot: 'Turn PDFs into other formats and back.',
    sections: [
      {
        title: 'Export PDF to',
        type: 'list',
        items: [
          { name: 'Microsoft Word', icon: 'file' },
          { name: 'Spreadsheet', icon: 'organize' },
          { name: 'Presentation', icon: 'image' },
          { name: 'Image', icon: 'image' },
        ],
      },
      {
        title: 'Create PDF from',
        type: 'list',
        items: [
          { name: 'Files', icon: 'file' },
          { name: 'Scanner', icon: 'scan' },
          { name: 'Web page', icon: 'link' },
          { name: 'Combine files', icon: 'combine' },
        ],
      },
    ],
  },
  esign: {
    title: 'E-Sign',
    foot: 'Sign documents and collect signatures.',
    sections: [
      {
        title: 'Sign',
        type: 'list',
        items: [
          { name: 'Fill & Sign', icon: 'sign' },
          { name: 'Add initials', icon: 'esign' },
        ],
      },
      {
        title: 'Request',
        type: 'list',
        items: [
          { name: 'Request e-signatures', icon: 'send' },
          { name: 'Prepare a form', icon: 'form' },
          { name: 'Track agreements', icon: 'comment' },
        ],
      },
    ],
  },
};
