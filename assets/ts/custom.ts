/**
 * 首頁文章搜尋 + 分類 / 標籤篩選。
 * 由 Stack 主題自動載入（assets/ts/custom.ts），只在有 #post-filter 的頁面啟用。
 * 資料來源：/index.json（layouts/index.json）。篩選狀態同步到網址 ?q=&cat=&tag=，可直接分享。
 */

interface Term {
    name: string;
    url: string;
}

interface Post {
    title: string;
    url: string;
    date: string;
    description: string;
    readingTime: string;
    categories: Term[];
    tags: Term[];
    haystack?: string;
}

interface FilterState {
    q: string;
    cat: string;
    tags: string[];
}

class PostFilter {
    private root: HTMLElement;
    private input: HTMLInputElement;
    private defaultView: HTMLElement;
    private results: HTMLElement;
    private status: HTMLElement;
    private summary: HTMLElement;
    private empty: HTMLElement;
    private catButtons: HTMLButtonElement[];
    private tagButtons: HTMLButtonElement[];
    private posts: Post[] | null = null;
    private loading: Promise<Post[]> | null = null;
    private state: FilterState = { q: '', cat: '', tags: [] };

    constructor(root: HTMLElement) {
        this.root = root;
        this.input = document.getElementById('post-filter-q') as HTMLInputElement;
        this.defaultView = document.getElementById('post-filter-default') as HTMLElement;
        this.results = document.getElementById('post-filter-results') as HTMLElement;
        this.status = document.getElementById('post-filter-status') as HTMLElement;
        this.summary = document.getElementById('post-filter-summary') as HTMLElement;
        this.empty = document.getElementById('post-filter-empty') as HTMLElement;
        this.catButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-pf-cat]'));
        this.tagButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-pf-tag]'));
        this.bind();
        this.readUrl();
    }

    private bind() {
        let timer: number | undefined;
        this.input.addEventListener('input', () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => this.update({ q: this.input.value }), 120);
        });

        this.catButtons.forEach((btn) =>
            btn.addEventListener('click', () => this.update({ cat: btn.dataset.pfCat || '' }))
        );

        // 面板上的標籤與文章卡片上的 #標籤 都走同一個 toggle（事件委派，含 JS 動態產生的卡片）
        document.addEventListener('click', (e) => {
            const el = (e.target as HTMLElement).closest<HTMLElement>('[data-pf-tag]');
            if (!el) return;
            e.preventDefault();
            this.toggleTag(el.dataset.pfTag || '');
            if (!this.root.contains(el)) this.root.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });

        document.getElementById('post-filter-clear')?.addEventListener('click', () => {
            this.input.value = '';
            this.update({ q: '', cat: '', tags: [] });
            this.input.focus();
        });

        const more = document.getElementById('post-filter-more');
        more?.addEventListener('click', () => {
            const expanded = this.root.classList.toggle('show-all-tags');
            more.setAttribute('aria-expanded', String(expanded));
            more.textContent = expanded ? '收合標籤' : more.dataset.label || more.textContent;
        });
        if (more) more.dataset.label = more.textContent?.trim();

        // 按 / 聚焦搜尋框（輸入中不攔截）
        document.addEventListener('keydown', (e) => {
            if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
            const t = e.target as HTMLElement;
            if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
            e.preventDefault();
            this.input.focus();
        });
    }

    private readUrl() {
        const params = new URLSearchParams(window.location.search);
        const q = params.get('q') || '';
        const cat = params.get('cat') || '';
        const tags = params.getAll('tag').filter(Boolean);
        if (q || cat || tags.length) {
            this.input.value = q;
            this.update({ q, cat, tags }, false);
        }
    }

    private writeUrl() {
        const url = new URL(window.location.href);
        url.search = '';
        if (this.state.q.trim()) url.searchParams.set('q', this.state.q.trim());
        if (this.state.cat) url.searchParams.set('cat', this.state.cat);
        this.state.tags.forEach((t) => url.searchParams.append('tag', t));
        window.history.replaceState(null, '', url.toString());
    }

    private toggleTag(tag: string) {
        if (!tag) return;
        const tags = this.state.tags.includes(tag)
            ? this.state.tags.filter((t) => t !== tag)
            : [...this.state.tags, tag];
        this.update({ tags });
    }

    private load(): Promise<Post[]> {
        if (this.posts) return Promise.resolve(this.posts);
        if (!this.loading) {
            this.loading = fetch(this.root.dataset.index as string)
                .then((res) => res.json())
                .then((data: Post[]) => {
                    data.forEach((p) => {
                        p.haystack = [
                            p.title,
                            p.description,
                            ...p.tags.map((t) => t.name),
                            ...p.categories.map((c) => c.name),
                        ].join(' ').toLowerCase();
                    });
                    this.posts = data;
                    return data;
                });
        }
        return this.loading;
    }

    private async update(patch: Partial<FilterState>, syncUrl = true) {
        this.state = { ...this.state, ...patch };
        if (syncUrl) this.writeUrl();
        this.renderControls(null);

        const active = this.isActive();
        this.defaultView.hidden = active;
        this.status.hidden = !active;
        if (!active) {
            this.results.hidden = true;
            this.empty.hidden = true;
            if (this.posts) this.renderControls(this.posts);
            return;
        }

        const posts = await this.load();
        this.render(posts);
    }

    private isActive(): boolean {
        return Boolean(this.state.q.trim() || this.state.cat || this.state.tags.length);
    }

    /** 關鍵字以空白切成多個詞，每個詞都要出現在標題 / 摘要 / 標籤 / 分類其中之一 */
    private matches(p: Post, s: FilterState, ignore: 'cat' | null = null): boolean {
        const words = s.q.toLowerCase().split(/\s+/).filter(Boolean);
        if (!words.every((w) => (p.haystack as string).includes(w))) return false;
        if (ignore !== 'cat' && s.cat && !p.categories.some((c) => c.name === s.cat)) return false;
        const names = p.tags.map((t) => t.name);
        return s.tags.every((t) => names.includes(t));
    }

    private render(posts: Post[]) {
        const shown = posts.filter((p) => this.matches(p, this.state));
        this.renderControls(posts);

        const parts: string[] = [];
        if (this.state.q.trim()) parts.push(`「${this.state.q.trim()}」`);
        if (this.state.cat) parts.push(`分類 ${this.state.cat}`);
        if (this.state.tags.length) parts.push(this.state.tags.map((t) => `#${t}`).join(' + '));
        this.summary.textContent = `符合 ${parts.join('、')} 的文章：${shown.length} 篇`;

        this.results.replaceChildren(...shown.map((p) => this.card(p)));
        this.results.hidden = shown.length === 0;
        this.empty.hidden = shown.length > 0;
    }

    /** 更新按鈕選取狀態；有資料時一併更新篇數（分類：不計分類條件；標籤：再加選這個標籤後的篇數） */
    private renderControls(posts: Post[] | null) {
        this.catButtons.forEach((btn) => {
            const cat = btn.dataset.pfCat || '';
            const on = cat === this.state.cat;
            btn.classList.toggle('is-selected', on);
            btn.setAttribute('aria-pressed', String(on));
            if (posts) {
                const base = posts.filter((p) => this.matches(p, this.state, 'cat'));
                const n = cat ? base.filter((p) => p.categories.some((c) => c.name === cat)).length : base.length;
                this.setCount(btn, n);
            }
        });

        this.tagButtons.forEach((btn) => {
            const tag = btn.dataset.pfTag || '';
            const on = this.state.tags.includes(tag);
            btn.classList.toggle('is-selected', on);
            btn.setAttribute('aria-pressed', String(on));
            if (posts) {
                const tags = on ? this.state.tags : [...this.state.tags, tag];
                const n = posts.filter((p) => this.matches(p, { ...this.state, tags })).length;
                this.setCount(btn, n);
                btn.classList.toggle('is-empty', n === 0 && !on);
            }
        });

        // 卡片上的 #標籤 標示目前已選取
        document.querySelectorAll<HTMLElement>('.post-filter-card-tags [data-pf-tag]').forEach((a) => {
            a.classList.toggle('is-selected', this.state.tags.includes(a.dataset.pfTag || ''));
        });
    }

    private setCount(btn: HTMLElement, n: number) {
        const span = btn.querySelector('.post-filter__count');
        if (span) span.textContent = String(n);
    }

    /** 產生與主題 article-list/default 相同結構的卡片，沿用主題樣式 */
    private card(p: Post): HTMLElement {
        const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
            const node = document.createElement(tag);
            if (cls) node.className = cls;
            if (text) node.textContent = text;
            return node;
        };
        const link = (href: string, text: string) => {
            const a = el('a', '', text);
            a.href = href;
            return a;
        };
        const icon = (id: string) => {
            const tpl = document.getElementById(id) as HTMLTemplateElement | null;
            return tpl ? tpl.content.cloneNode(true) : document.createTextNode('');
        };

        const article = el('article');
        const header = el('header', 'article-header');
        const details = el('div', 'article-details');

        if (p.categories.length) {
            const cats = el('header', 'article-category');
            p.categories.forEach((c) => cats.append(link(c.url, c.name)));
            details.append(cats);
        }

        const titleWrap = el('div', 'article-title-wrapper');
        const h2 = el('h2', 'article-title');
        h2.append(link(p.url, p.title));
        titleWrap.append(h2);
        if (p.description) titleWrap.append(el('h3', 'article-subtitle', p.description));
        details.append(titleWrap);

        const time = el('footer', 'article-time');
        const d = el('div');
        d.append(icon('post-filter-icon-date'), el('time', 'article-time--published', p.date));
        const r = el('div');
        r.append(icon('post-filter-icon-clock'), el('time', 'article-time--reading', p.readingTime));
        time.append(d, r);
        details.append(time);

        header.append(details);
        article.append(header);

        if (p.tags.length) {
            const tags = el('footer', 'post-filter-card-tags');
            p.tags.forEach((t) => {
                const a = link(t.url, `#${t.name}`);
                a.dataset.pfTag = t.name;
                if (this.state.tags.includes(t.name)) a.classList.add('is-selected');
                tags.append(a);
            });
            article.append(tags);
        }
        return article;
    }
}

function initPostFilter() {
    const root = document.getElementById('post-filter');
    if (root) new PostFilter(root);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPostFilter);
} else {
    initPostFilter();
}
