'kiwi public';

const CANVAS_SIZE = 32;

const DEFAULT_OPTIONS = {
    width: 7,
    height: 9,
    color: '#ffffff',
    background: '#b32d2d',
    fallback: true,
};

function drawRoundedRect(ctx, x, y, w, h, radius) {
    const r = Math.min(radius, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

export default class FaviconBadge {
    constructor(opts = {}) {
        this.options = Object.assign({}, DEFAULT_OPTIONS, opts);
        this.originalHref = null;
        this.baseImage = null;
        this.loadingBaseImage = false;
        this.currentCount = 0;
    }

    _getFaviconLink() {
        if (typeof document === 'undefined' || !document.querySelector) {
            return null;
        }
        return document.querySelector('link[rel*="icon"]');
    }

    _loadBaseImage(href) {
        if (!href || this.loadingBaseImage || typeof Image === 'undefined') {
            return;
        }

        this.loadingBaseImage = true;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            this.baseImage = img;
            if (this.currentCount) {
                this._render(this.currentCount);
            }
        };
        img.onerror = () => {
            this.baseImage = null;
        };
        img.src = href;
    }

    _formatLabel(count) {
        const numeric = Number(count);
        if (Number.isFinite(numeric)) {
            return numeric > 99 ? '99+' : String(Math.floor(numeric));
        }
        return String(count).slice(0, 3);
    }

    _render(count) {
        const link = this._getFaviconLink();
        if (!link) {
            return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = CANVAS_SIZE;
        canvas.height = CANVAS_SIZE;

        const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
        if (!ctx) {
            return;
        }

        ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

        if (this.baseImage && this.baseImage.complete && this.baseImage.naturalWidth > 0) {
            try {
                ctx.drawImage(this.baseImage, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
            } catch {
                // Ignore image draw failure and render badge alone
            }
        }

        const label = this._formatLabel(count);
        const badgeH = 18;
        let badgeW = 18;
        if (label.length >= 3) {
            badgeW = 28;
        } else if (label.length === 2) {
            badgeW = 22;
        }

        const badgeX = CANVAS_SIZE - badgeW;
        const badgeY = CANVAS_SIZE - badgeH;

        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 5);
        ctx.fillStyle = this.options.background;
        ctx.fill();

        ctx.font = `bold ${label.length >= 3 ? 11 : 13}px sans-serif`;
        ctx.fillStyle = this.options.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, badgeX + (badgeW / 2), badgeY + (badgeH / 2) + 1);

        try {
            const dataUrl = canvas.toDataURL('image/png');
            if (dataUrl) {
                link.setAttribute('href', dataUrl);
            }
        } catch {
            // Safely no-op if canvas is tainted or unsupported
        }
    }

    setCount(count) {
        const numeric = Number(count);
        if (!count || (Number.isFinite(numeric) && numeric <= 0)) {
            this.reset();
            return;
        }

        const link = this._getFaviconLink();
        if (!link) {
            return;
        }

        if (this.originalHref === null) {
            this.originalHref = link.getAttribute('href') || '';
        }

        this.currentCount = count;
        this._loadBaseImage(this.originalHref);
        this._render(count);
    }

    reset() {
        this.currentCount = 0;
        if (this.originalHref === null) {
            return;
        }

        const link = this._getFaviconLink();
        if (link) {
            link.setAttribute('href', this.originalHref);
        }
    }
}

export function createFaviconBadge(opts) {
    return new FaviconBadge(opts);
}
