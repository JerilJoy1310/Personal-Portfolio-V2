// HTML for the info panels and the classic view. Pure functions, so the same
// code renders panels in the browser and the static résumé at build time.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const host = (url) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

function dateRange(r) {
  if (!r.start) return '';
  return r.end && r.end !== r.start ? `${r.start} – ${r.end}` : r.start;
}

function meta(parts) {
  const items = parts.filter(Boolean);
  return items.length ? `<p class="meta">${items.map((p) => `<span>${esc(p)}</span>`).join('')}</p>` : '';
}

function list(points) {
  return points?.length ? `<ul class="points">${points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '';
}

export function roleHtml(role, h = 'h3') {
  const groups = (role.groups || []).map((g) => `<h4>${esc(g.name)}</h4>${list(g.points)}`).join('');
  return `<article class="role"><${h}>${esc(role.title)}</${h}>${meta([dateRange(role), [role.type, role.location].filter(Boolean).join(', ')])}${list(role.points)}${groups}</article>`;
}

export function companyHtml(e, { titleTag = 'h2', roleTag = 'h3' } = {}) {
  return `<${titleTag}>${esc(e.company)}</${titleTag}>${e.roles.map((r) => roleHtml(r, roleTag)).join('')}`;
}

function entriesHtml(entries) {
  return entries.map((e) => `<section class="entry"><h3>${esc(e.company)}</h3>${e.roles.map((r) => roleHtml(r, 'h4')).join('')}</section>`).join('');
}

export function aboutHtml(c) {
  return `
    <h2>About</h2>
    <p class="lede">${esc(c.headline)}</p>
    ${meta([c.currentRole, c.location])}
    ${c.about.map((p) => `<p>${esc(p)}</p>`).join('')}
    <h3>Languages</h3>
    <ul class="plain">${c.languages.map((l) => `<li><strong>${esc(l.name)}</strong> <span class="muted">${esc(l.level)}</span></li>`).join('')}</ul>`;
}

export function skillsHtml(c) {
  return `
    <h2>Skills</h2>
    <p class="muted">Top skills on LinkedIn: ${c.topSkills.map(esc).join(', ')}.</p>
    ${c.skills.map((g) => `<h3>${esc(g.group)}</h3><ul class="chips">${g.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`).join('')}`;
}

export function certificationsHtml(c) {
  const groups = new Map();
  for (const cert of c.certifications) {
    if (!groups.has(cert.issuer)) groups.set(cert.issuer, []);
    groups.get(cert.issuer).push(cert);
  }
  return `
    <h2>Certifications</h2>
    <p class="muted">${c.certifications.length} licenses and certificates, grouped by issuer.</p>
    ${[...groups].map(([issuer, items]) => `
      <h3>${esc(issuer)}</h3>
      <ul class="dated">${items.map((i) => `<li><span>${esc(i.name)}</span><span class="muted">${esc([i.issued, i.note].filter(Boolean).join(', '))}</span></li>`).join('')}</ul>`).join('')}`;
}

export function honorsHtml(c) {
  return `
    <h2>Honors and awards</h2>
    <ul class="stacked">${c.honors.map((h) => `<li><strong>${esc(h.title)}</strong>${h.by || h.date ? `<span class="muted">${esc([h.by, h.date].filter(Boolean).join(', '))}</span>` : ''}</li>`).join('')}</ul>`;
}

export function educationHtml(c) {
  const campus = c.experience.filter((e) => e.district === 'campus');
  return `
    <h2>Education</h2>
    ${c.education.map((e) => `<section class="entry"><h3>${esc(e.school)}</h3>${meta([e.degree, e.dates])}</section>`).join('')}
    ${campus.length ? `<h3 class="sub">Student leadership</h3>${entriesHtml(campus)}` : ''}`;
}

export function internshipsHtml(c) {
  const items = c.experience.filter((e) => e.district === 'internships');
  return `<h2>Internships</h2><p class="muted">Early roles in engineering, networks, EVs and business.</p>${entriesHtml(items)}`;
}

export function communityHtml(c) {
  const items = c.experience.filter((e) => e.district === 'community');
  return `<h2>Community</h2>${entriesHtml(items)}`;
}

export function projectsHtml(c) {
  return `
    <h2>Projects</h2>
    ${c.projects.map((p) => `
      <section class="entry">
        <h3>${esc(p.name)}</h3>
        ${meta([p.dates])}
        <p>${esc(p.summary)}</p>
        ${p.tags?.length ? `<p class="muted small">Skills: ${p.tags.map(esc).join(', ')}</p>` : ''}
        ${p.link ? `<p><a href="${esc(p.link)}" target="_blank" rel="noopener">Visit ${esc(host(p.link))}</a></p>` : ''}
      </section>`).join('')}`;
}

export function contactHtml(c) {
  const l = c.links;
  const rows = [
    l.email && ['Email', `mailto:${l.email}`, l.email],
    l.linkedin && ['LinkedIn', l.linkedin, host(l.linkedin)],
    l.github && ['GitHub', l.github, host(l.github)],
    l.website && ['Website', l.website, host(l.website)],
  ].filter(Boolean);
  return `
    <h2>Contact</h2>
    <p>${esc(c.about[c.about.length - 1])}</p>
    <ul class="contact">${rows.map(([k, href, text]) => `<li><span class="muted">${k}</span><a href="${esc(href)}"${href.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${esc(text)}</a></li>`).join('')}</ul>`;
}

export function panelHtml(zone, c) {
  switch (zone.kind) {
    case 'about': return aboutHtml(c);
    case 'company': return companyHtml(zone.data);
    case 'projects': return projectsHtml(c);
    case 'skills': return skillsHtml(c);
    case 'certifications': return certificationsHtml(c);
    case 'honors': return honorsHtml(c);
    case 'education': return educationHtml(c);
    case 'internships': return internshipsHtml(c);
    case 'community': return communityHtml(c);
    case 'contact': return contactHtml(c);
    default: return `<h2>${esc(zone.title)}</h2>`;
  }
}

// The full résumé page, rendered into index.html for readers, recruiters and search engines.
export function classicHtml(c) {
  const l = c.links;
  const section = (id, title, body) => `<section id="${id}" aria-labelledby="${id}-h"><h2 id="${id}-h">${title}</h2>${body}</section>`;
  const strip = (html) => html.replace(/^\s*<h2>[^<]*<\/h2>/, '');
  return `
  <div class="classic__inner">
    <header class="classic__head">
      <h1 id="classic-title" tabindex="-1">${esc(c.name)}</h1>
      <p class="lede">${esc(c.headline)}</p>
      ${meta([c.currentRole, c.location])}
      <p class="classic__links">
        ${l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : ''}
        ${l.linkedin ? `<a href="${esc(l.linkedin)}" target="_blank" rel="noopener">LinkedIn</a>` : ''}
        ${l.github ? `<a href="${esc(l.github)}" target="_blank" rel="noopener">GitHub</a>` : ''}
      </p>
    </header>
    <nav class="classic__nav" aria-label="Sections">
      <a href="#c-about">About</a><a href="#c-experience">Experience</a><a href="#c-projects">Projects</a><a href="#c-skills">Skills</a><a href="#c-certifications">Certifications</a><a href="#c-education">Education</a><a href="#c-honors">Honors</a>
    </nav>
    ${section('c-about', 'About', c.about.map((p) => `<p>${esc(p)}</p>`).join('') + `<p class="muted">Languages: ${c.languages.map((x) => `${esc(x.name)} (${esc(x.level.toLowerCase())})`).join(', ')}.</p>`)}
    ${section('c-experience', 'Experience', c.experience.map((e) => `<section class="entry"><h3>${esc(e.company)}</h3>${e.roles.map((r) => roleHtml(r, 'h4')).join('')}</section>`).join(''))}
    ${section('c-projects', 'Projects', strip(projectsHtml(c)))}
    ${section('c-skills', 'Skills', strip(skillsHtml(c)))}
    ${section('c-certifications', 'Certifications', strip(certificationsHtml(c)))}
    ${section('c-education', 'Education', c.education.map((e) => `<section class="entry"><h3>${esc(e.school)}</h3>${meta([e.degree, e.dates])}</section>`).join(''))}
    ${section('c-honors', 'Honors and awards', strip(honorsHtml(c)))}
    <footer class="classic__foot"><p class="muted small">Content from Jeril’s LinkedIn profile.</p></footer>
  </div>`;
}
