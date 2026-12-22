(function () {
    const UNLOCK_KEY = 'freePdfUnlockedMonth';
    const monthNames = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
    ];

    function currentMonthNumber(timeZone) {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: timeZone || 'America/New_York',
            month: 'numeric',
            year: 'numeric',
        }).formatToParts(new Date());
        const month = Number(parts.find((part) => part.type === 'month').value);
        const year = Number(parts.find((part) => part.type === 'year').value);
        return { month: month, year: year, key: year + '-' + String(month).padStart(2, '0') };
    }

    function showMessage(el, text, kind) {
        if (!el) return;
        el.textContent = text;
        el.className = 'free-pdf-message' + (kind ? ' ' + kind : '');
    }

    function unlockDownload(offer) {
        const form = document.getElementById('free-pdf-form');
        const download = document.getElementById('free-pdf-download');
        if (form) form.hidden = true;
        if (download) {
            download.hidden = false;
            download.href = offer.file;
            download.setAttribute('download', offer.downloadName);
            download.textContent = 'Download ' + offer.title;
        }
    }

    function applyOffer(config) {
        const when = currentMonthNumber(config.timezone);
        const offerId = config.months[String(when.month)];
        const offer = config.offers[offerId];
        if (!offer) throw new Error('No free PDF is scheduled for this month.');

        document.getElementById('free-pdf-month').textContent =
            monthNames[when.month - 1] + ' ' + when.year;
        document.getElementById('free-pdf-title').textContent = offer.title;
        document.getElementById('free-pdf-subtitle').textContent = offer.subtitle;
        const preview = document.getElementById('free-pdf-preview');
        preview.src = offer.preview;
        preview.alt = 'Preview of ' + offer.title;

        try {
            if (localStorage.getItem(UNLOCK_KEY) === when.key) {
                unlockDownload(offer);
                showMessage(
                    document.getElementById('free-pdf-message'),
                    'This month’s PDF is ready.',
                    'info'
                );
            }
        } catch (e) {}

        return { offer: offer, when: when };
    }

    document.addEventListener('DOMContentLoaded', function () {
        const message = document.getElementById('free-pdf-message');
        fetch('free-pdf.json')
            .then(function (response) {
                if (!response.ok) throw new Error('Could not load this month’s free PDF.');
                return response.json();
            })
            .then(function (config) {
                const current = applyOffer(config);
                const form = document.getElementById('free-pdf-form');
                const input = form.querySelector('input[name="email"]');
                const button = form.querySelector('button[type="submit"]');

                form.addEventListener('submit', function (event) {
                    event.preventDefault();
                    const email = (input.value || '').trim();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                        showMessage(message, 'Please enter a valid email address.', 'error');
                        return;
                    }

                    button.disabled = true;
                    button.textContent = 'Joining...';
                    const fd = new FormData();
                    fd.append('email', email);
                    fd.append('source', location.href);
                    fd.append('offer', current.offer.id);
                    fd.append('month', current.when.key);
                    fd.append('ts', new Date().toISOString());

                    fetch(config.basinEndpoint, {
                        method: 'POST',
                        headers: { Accept: 'application/json' },
                        body: fd,
                    })
                        .then(function (response) {
                            if (!response.ok) throw new Error('Signup failed');
                            try { localStorage.setItem(UNLOCK_KEY, current.when.key); } catch (e) {}
                            unlockDownload(current.offer);
                            showMessage(message, 'You’re on the list. Download this month’s PDF below.', 'success');
                            input.value = '';
                        })
                        .catch(function () {
                            try {
                                form.action = config.basinEndpoint;
                                form.method = 'POST';
                                showMessage(message, 'Submitting…', 'info');
                                form.submit();
                            } catch (e) {
                                showMessage(message, 'Something went wrong. Please try again.', 'error');
                            }
                        })
                        .finally(function () {
                            button.disabled = false;
                            button.textContent = 'Get this month’s PDF';
                        });
                });
            })
            .catch(function (error) {
                showMessage(message, error.message || 'Could not load this month’s free PDF.', 'error');
            });
    });
})();
