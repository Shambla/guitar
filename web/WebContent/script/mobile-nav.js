/* Shared mobile collapsible navigation & tools bar (active <= 768px).
   Keeps desktop layout completely unchanged while freeing up screen space on phones. */
(function () {
	'use strict';

	function initMobileNav() {
		var nav = document.querySelector('nav');
		if (!nav || nav.dataset.mobileNavInit === '1') return;
		nav.dataset.mobileNavInit = '1';
		nav.classList.add('mobile-nav-ready');
		document.body.classList.add('mobile-nav-active');

		var menuPanel = nav.querySelector('.content') || nav.querySelector('.nav-links');
		if (!menuPanel) return;

		var hasMusic = !!nav.querySelector('#music-container');
		var hasCreatorTools = !!document.getElementById('creator-tools-panel');
		var hasChatFab = !!document.getElementById('chatFab');
		var hasTools = hasMusic || hasCreatorTools || hasChatFab;

		// Build compact mobile top bar
		var bar = document.createElement('div');
		bar.className = 'mobile-nav-bar';

		var brand = document.createElement('a');
		brand.className = 'mobile-nav-brand';
		brand.href = 'index.html';
		brand.textContent = 'Brian Streckfus';
		bar.appendChild(brand);

		var actions = document.createElement('div');
		actions.className = 'mobile-nav-actions';

		var toolsBtn = null;
		var toolsDrawer = null;

		if (hasTools) {
			toolsBtn = document.createElement('button');
			toolsBtn.type = 'button';
			toolsBtn.className = 'mobile-nav-btn mobile-tools-toggle';
			toolsBtn.setAttribute('aria-label', 'Tools and Extras');
			toolsBtn.setAttribute('aria-expanded', 'false');
			toolsBtn.innerHTML = '<span aria-hidden="true">&#9881;</span><span class="mobile-btn-label">Tools</span>';
			actions.appendChild(toolsBtn);

			toolsDrawer = document.createElement('div');
			toolsDrawer.className = 'mobile-tools-drawer';
			toolsDrawer.setAttribute('aria-label', 'Tools and Extras');

			if (hasMusic) {
				var musicSlot = document.createElement('div');
				musicSlot.className = 'mobile-tools-music-slot';
				toolsDrawer.appendChild(musicSlot);
			}

			var toolButtonsWrap = document.createElement('div');
			toolButtonsWrap.className = 'mobile-tools-buttons';

			if (hasCreatorTools) {
				var ctBtn = document.createElement('button');
				ctBtn.type = 'button';
				ctBtn.className = 'mobile-tool-action';
				ctBtn.textContent = 'Creator Tools';
				ctBtn.addEventListener('click', function () {
					closeAll();
					if (typeof window.openCreatorToolsPanel === 'function') {
						window.openCreatorToolsPanel();
					} else {
						var panel = document.getElementById('creator-tools-panel');
						if (panel) panel.classList.add('open');
					}
				});
				toolButtonsWrap.appendChild(ctBtn);
			}

			if (hasChatFab) {
				var chatBtn = document.createElement('button');
				chatBtn.type = 'button';
				chatBtn.className = 'mobile-tool-action';
				chatBtn.textContent = 'Assistant Chat';
				chatBtn.addEventListener('click', function () {
					closeAll();
					var fab = document.getElementById('chatFab');
					if (fab) fab.click();
				});
				toolButtonsWrap.appendChild(chatBtn);
			}

			if (toolButtonsWrap.children.length > 0) {
				toolsDrawer.appendChild(toolButtonsWrap);
			}
		}

		var menuBtn = document.createElement('button');
		menuBtn.type = 'button';
		menuBtn.className = 'mobile-nav-btn mobile-menu-toggle';
		menuBtn.setAttribute('aria-label', 'Toggle navigation menu');
		menuBtn.setAttribute('aria-expanded', 'false');
		menuBtn.innerHTML = '<span aria-hidden="true">&#9776;</span><span class="mobile-btn-label">Menu</span>';
		actions.appendChild(menuBtn);

		bar.appendChild(actions);

		// Insert mobile bar at the top of <nav>
		nav.insertBefore(bar, nav.firstChild);
		if (toolsDrawer) {
			nav.insertBefore(toolsDrawer, bar.nextSibling);
		}

		// Move #music-container into the tools drawer on mobile viewports, restore on desktop
		var musicContainer = nav.querySelector('#music-container');
		var musicOriginalParent = musicContainer ? musicContainer.parentNode : null;
		var musicSlotEl = toolsDrawer ? toolsDrawer.querySelector('.mobile-tools-music-slot') : null;

		function syncResponsiveLayout() {
			var isMobile = window.innerWidth <= 768;
			if (musicContainer && musicSlotEl && musicOriginalParent) {
				if (isMobile && musicContainer.parentNode !== musicSlotEl) {
					musicSlotEl.appendChild(musicContainer);
				} else if (!isMobile && musicContainer.parentNode !== musicOriginalParent) {
					musicOriginalParent.appendChild(musicContainer);
				}
			}
			if (!isMobile) {
				closeAll();
			}
		}

		function closeAll() {
			nav.classList.remove('mobile-menu-open');
			nav.classList.remove('mobile-tools-open');
			menuBtn.setAttribute('aria-expanded', 'false');
			if (toolsBtn) toolsBtn.setAttribute('aria-expanded', 'false');
		}

		menuBtn.addEventListener('click', function (e) {
			e.stopPropagation();
			var willOpen = !nav.classList.contains('mobile-menu-open');
			closeAll();
			if (willOpen) {
				nav.classList.add('mobile-menu-open');
				menuBtn.setAttribute('aria-expanded', 'true');
			}
		});

		if (toolsBtn) {
			toolsBtn.addEventListener('click', function (e) {
				e.stopPropagation();
				var willOpen = !nav.classList.contains('mobile-tools-open');
				closeAll();
				if (willOpen) {
					nav.classList.add('mobile-tools-open');
					toolsBtn.setAttribute('aria-expanded', 'true');
				}
			});
		}

		// Close drawer when a nav link is tapped
		menuPanel.addEventListener('click', function (e) {
			if (e.target.closest('a')) {
				closeAll();
			}
		});

		// Close when tapping outside nav
		document.addEventListener('click', function (e) {
			if (!nav.contains(e.target)) {
				closeAll();
			}
		});

		// Close on Escape
		document.addEventListener('keydown', function (e) {
			if (e.key === 'Escape') closeAll();
		});

		window.addEventListener('resize', syncResponsiveLayout);
		syncResponsiveLayout();

		// Don't auto-reopen the Creator Tools drawer over content on phones
		if (window.innerWidth <= 768) {
			var ctPanel = document.getElementById('creator-tools-panel');
			if (ctPanel) ctPanel.classList.remove('open');
		}
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', initMobileNav);
	} else {
		initMobileNav();
	}
})();
