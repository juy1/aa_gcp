// Shared API URL helper — used by every page that calls /api/*.
// Workbench-safe: builds paths relative to the current folder, not the
// page filename, so proxy path prefixes keep working.
function getApiUrl(routeName) {
  let basePath = window.location.pathname;
  const lastSlash = basePath.lastIndexOf('/');
  const lastSegment = basePath.substring(lastSlash + 1);
  // If the last path segment looks like a filename (has a dot, e.g.
  // "dashboard.html"), strip it so API calls resolve relative to the
  // containing folder, not get nested inside the page's own filename.
  if (lastSegment.indexOf('.') !== -1) {
    basePath = basePath.substring(0, lastSlash + 1);
  } else if (basePath.charAt(basePath.length - 1) !== '/') {
    basePath = basePath + '/';
  }
  return basePath + routeName;
}
