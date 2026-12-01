/* Small, self-contained avatars for friend records. */
window.ledgerAvatar = function ledgerAvatar(icon, color) {
  const bg = typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#613DAA';
  const figures = {
    butterfly: '<path d="M23 22C19 12 9 12 9 19c0 5 5 7 10 7-6 1-8 4-6 7 3 5 9 0 11-5 2 5 8 10 11 5 2-3 0-6-6-7 5 0 10-2 10-7 0-7-10-7-14 3Z" fill="#D5C3F4"/><path d="M24 18v13m0-12-3-4m3 4 3-4" stroke="#42246E" stroke-width="2.2" stroke-linecap="round"/><circle cx="17" cy="20" r="2" fill="#9B79D7"/><circle cx="31" cy="20" r="2" fill="#9B79D7"/>',
    penguin: '<path d="M24 7c-8 0-13 7-13 17 0 8 5 14 13 14s13-6 13-14C37 14 32 7 24 7Z" fill="#26232B"/><path d="M15 28c0-5 3-9 9-9s9 4 9 9c0 6-4 9-9 9s-9-3-9-9Z" fill="#FFFDF7"/><circle cx="19" cy="18" r="3.1" fill="#FFFDF7"/><circle cx="29" cy="18" r="3.1" fill="#FFFDF7"/><circle cx="19" cy="18" r="1.65" fill="#211D25"/><circle cx="29" cy="18" r="1.65" fill="#211D25"/><path d="m21 23 3-2 3 2-3 3Z" fill="#E98938"/><path d="M16 38h5m6 0h5" stroke="#C46D2B" stroke-width="3" stroke-linecap="round"/>',
    dot: '<circle cx="24" cy="19" r="7" fill="#fff" fill-opacity=".88"/><path d="M11 38c1-7 6-11 13-11s12 4 13 11" fill="#fff" fill-opacity=".88"/>'
  };
  const offsetY = icon === 'penguin' ? 1 : icon === 'dot' ? -1 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><rect width="48" height="48" rx="14" fill="${bg}"/><g transform="translate(0 ${offsetY})">${figures[icon] || figures.dot}</g></svg>`;
};
