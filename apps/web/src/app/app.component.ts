import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CatalogApiService, CatalogItem, Recommendation } from './catalog-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule],
  styles: [`.recommendation{display:block;border-radius:8px;padding:12px 10px;margin:0 -10px;transition:background .15s ease}.recommendation:hover{background:#eeeee7}.recommendation-select{display:flex;align-items:flex-start;gap:13px;width:100%;padding:0;border:0;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}.recommendation-select:focus-visible,.catalog-link:focus-visible{outline:2px solid #71896f;outline-offset:3px;border-radius:4px}.catalog-link{display:inline-block;margin:8px 0 0 31px;color:#526d55;font-size:11px;font-weight:650;text-decoration:underline;text-underline-offset:3px}.catalog-link:hover{color:#284b37}`],
  template: `
    <main class="shell">
      <header class="topbar">
        <a class="brand" href="/" aria-label="Lubukat Startseite"><span class="brand-mark">L</span><span>lubukat</span></a>
        <span class="library-label">Bücherei Ludesch</span>
      </header>

      <section class="intro">
        <p class="eyebrow">ENTDECKE DEIN NÄCHSTES LIEBLINGSMEDIUM</p>
        <h1>Was hat dir<br><em>gefallen?</em></h1>
        <p class="lead">Finde Medien, die zu deinem Geschmack passen – direkt aus dem Bestand der Bücherei Ludesch.</p>
      </section>

      <section class="search-panel">
        <label for="query">Suche nach Titel oder Autor:in</label>
        <div class="search-row">
          <input id="query" type="search" placeholder="z. B. Der kleine Prinz" [value]="query"
            (input)="onQuery($event)" (keydown.enter)="search()" />
          <button (click)="search()" [disabled]="loading || query.trim().length < 2">Suchen <span>→</span></button>
        </div>
        <p class="hint">Mindestens zwei Zeichen eingeben.</p>
      </section>

      <p class="status" *ngIf="error">{{ error }}</p>
      <section class="results" *ngIf="!selected && results.length">
        <div class="section-heading"><div><p class="eyebrow">KATALOG</p><h2>Welches Medium meinst du?</h2></div><span>{{results.length}} Treffer</span></div>
        <button class="result-row" *ngFor="let item of results" (click)="select(item)">
          <span class="cover small" [class.no-cover]="!item.cover">
            <img *ngIf="item.cover" [src]="item.cover" [alt]="'Cover: ' + item.title" loading="lazy">
            <span *ngIf="!item.cover">L</span>
          </span>
          <span class="result-copy"><strong>{{item.title}}</strong><small>{{item.author || 'Autor:in unbekannt'}}</small></span>
          <span class="type">{{item.mediaType || 'Medium'}}</span><span class="arrow">→</span>
        </button>
      </section>

      <section class="selected" *ngIf="selected">
        <button class="back" (click)="reset()">← Andere Suche</button>
        <div class="source-card">
          <span class="cover large" [class.no-cover]="!selected.cover">
            <img *ngIf="selected.cover" [src]="selected.cover" [alt]="'Cover: ' + selected.title">
            <span *ngIf="!selected.cover">L</span>
          </span>
          <div><p class="eyebrow">DEIN AUSGEWÄHLTES MEDIUM</p><h2>{{selected.title}}</h2>
            <p class="byline">{{selected.author}}</p><span class="pill">{{selected.mediaType || 'Medium'}}</span></div>
        </div>
        <div class="section-heading recommendation-heading"><div><p class="eyebrow">FÜR DICH ENTDECKT</p><h2>Das könnte dir auch gefallen</h2></div></div>
        <p class="hint" *ngIf="loading">Wir suchen passende Medien im Katalog …</p>
        <div class="recommendations" *ngIf="recommendations.length">
          <article class="recommendation" *ngFor="let rec of recommendations; let i = index">
            <button class="recommendation-select" type="button"
              [attr.aria-label]="'Empfehlungen für ' + rec.item.title + ' anzeigen'"
              (click)="select(rec.item)">
              <span class="rank">{{(i+1).toString().padStart(2,'0')}}</span>
              <span class="cover" [class.no-cover]="!rec.item.cover">
                <img *ngIf="rec.item.cover" [src]="rec.item.cover" [alt]="'Cover: ' + rec.item.title" loading="lazy">
                <span *ngIf="!rec.item.cover">L</span>
              </span>
              <span class="rec-copy"><h3>{{rec.item.title}}</h3><p>{{rec.item.author || 'Autor:in unbekannt'}}</p>
                <span class="pill" [class.other-type]="rec.item.mediaType !== selected.mediaType">{{rec.item.mediaType || 'Medium'}}</span>
                <small class="reason">{{reasonText(rec)}}</small></span>
            </button>
            <a *ngIf="rec.item.catalogUrl" class="catalog-link" [href]="rec.item.catalogUrl"
              target="_blank" rel="noopener noreferrer" (click)="$event.stopPropagation()">
              Im Literaia-Katalog ansehen ↗
            </a>
          </article>
        </div>
        <p class="empty" *ngIf="!loading && !recommendations.length && !error">Für dieses Medium wurden keine Empfehlungen gefunden.</p>
      </section>
      <footer>Ein Projekt für die <strong>Bücherei Ludesch</strong><span>·</span> Lubukat</footer>
    </main>
  `,
})
export class AppComponent {
  query = '';
  results: CatalogItem[] = [];
  selected: CatalogItem | null = null;
  recommendations: Recommendation[] = [];
  loading = false;
  error = '';

  constructor(private readonly catalogApi: CatalogApiService) {}

  onQuery(event: Event) { this.query = (event.target as HTMLInputElement).value; }

  async search() {
    if (this.query.trim().length < 2) return;
    this.loading = true; this.error = ''; this.selected = null; this.results = []; this.recommendations = [];
    try {
      this.results = await this.catalogApi.search(this.query.trim());
      if (!this.results.length) this.error = 'Keine Treffer gefunden. Versuche einen anderen Suchbegriff.';
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Die API ist derzeit nicht erreichbar.';
    } finally { this.loading = false; }
  }

  async select(item: CatalogItem) {
    this.selected = item; this.results = []; this.loading = true; this.error = ''; this.recommendations = [];
    try {
      const data = await this.catalogApi.recommendations(item.id);
      this.selected = data.source; this.recommendations = data.recommendations;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Empfehlungen konnten nicht geladen werden.';
    } finally { this.loading = false; }
  }

  reset() { this.selected = null; this.recommendations = []; this.results = []; this.error = ''; }

  reasonText(rec: Recommendation) {
    const labels = rec.reasons.map(r => r.type === 'shared_subject' ? 'Thema: ' + r.value :
      r.type === 'shared_interest' ? 'Interesse: ' + r.value :
      r.type === 'shared_contributor' ? 'Gemeinsame Mitwirkende' :
      r.type === 'related_systematics' ? 'Ähnliche Systematik' :
      r.type === 'similar_description' ? 'Ähnlicher Inhalt' :
      r.type === 'same_media_type' ? 'Gleiche Medienart' : '').filter(Boolean);
    return labels.slice(0, 2).join(' · ');
  }
}
