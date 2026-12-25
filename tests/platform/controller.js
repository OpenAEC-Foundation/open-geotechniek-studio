const frame = document.getElementById('studio');
const result = document.getElementById('result');
if (new URLSearchParams(location.search).has('late')) frame.src = '/app/index.html?late=1';
window.addEventListener('message', e => {
  if (e.source === frame.contentWindow && e.data?.test === 'geotechniek') result.textContent = JSON.stringify(e.data, null, 2);
});
document.querySelectorAll('button[data-command]').forEach(button => button.addEventListener('click', () => {
  frame.contentWindow.postMessage({ test: 'geotechniek-command', command: button.dataset.command }, '*');
}));
