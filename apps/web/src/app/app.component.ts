import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CatalogApiService, CatalogItem, GoogleBooksSuggestion, Recommendation } from './catalog-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule],
  styles: [`.recommendation{display:block;border-radius:8px;padding:12px 10px;margin:0 -10px;transition:background .15s ease}.recommendation:hover{background:#eeeee7}.recommendation-select{display:flex;align-items:flex-start;gap:13px;width:100%;padding:0;border:0;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}.recommendation-select:focus-visible,.catalog-link:focus-visible{outline:2px solid #71896f;outline-offset:3px;border-radius:4px}.catalog-link{display:inline-block;margin:8px 0 0 31px;color:#526d55;font-size:11px;font-weight:650;text-decoration:underline;text-underline-offset:3px}.catalog-link:hover{color:#284b37}.result-row{display:block;padding:12px 0;border-bottom:1px solid #e8e8e1}.result-select{display:flex;align-items:center;gap:13px;width:100%;padding:0;border:0;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}.result-select:focus-visible,.result-link:focus-visible{outline:2px solid #71896f;outline-offset:3px;border-radius:4px}.result-link{display:inline-block;margin:7px 0 0 65px;color:#526d55;font-size:11px;font-weight:650;text-decoration:underline;text-underline-offset:3px}.result-link:hover{color:#284b37}.match-details{margin:9px 0 0 31px;font-size:12px;color:#536052}.match-details summary{cursor:pointer;font-weight:650;color:#526d55}.match-list{display:grid;gap:8px;margin-top:9px}.match-row{display:grid;grid-template-columns:1fr auto;gap:3px 12px}.match-row strong{font-size:12px}.match-row small{grid-column:1/-1;color:#777;line-height:1.4}.match-track{grid-column:1/-1;height:5px;background:#e8e9e3;border-radius:8px;overflow:hidden}.match-fill{height:100%;background:#789477;border-radius:8px}.google-section{margin-top:38px;padding-top:26px;border-top:1px solid #e8e8e1}.google-card{display:flex;gap:13px;padding:13px 0;border-bottom:1px solid #e8e8e1}.google-copy{min-width:0;flex:1}.google-copy h3{margin:0 0 4px;font-size:15px;line-height:1.35}.google-copy p{margin:0 0 7px;color:#62665e;font-size:12px;line-height:1.5}.google-copy .description{margin-top:8px}.google-status{display:inline-block;margin-top:8px;font-size:11px;font-weight:650;color:#62665e}.google-status.present{color:#426d49}.catalog-diagnostic{margin-top:9px;font-size:11px;color:#535b51}.catalog-diagnostic summary{cursor:pointer;color:#8a5b32;font-weight:650}.catalog-diagnostic p{margin:7px 0}.diagnostic-match{padding:6px 8px;margin:5px 0;background:#f1f0e9;border-radius:4px;font-size:11px}.diagnostic-match small{display:block;color:#777;margin-top:2px}.google-link{display:inline-block;margin-top:8px;margin-right:12px;color:#526d55;font-size:11px;font-weight:650;text-decoration:underline;text-underline-offset:3px}.google-cover{width:54px;height:76px;flex:0 0 54px;object-fit:cover;border-radius:3px;background:#e8e8e1}.google-heading{display:flex;justify-content:space-between;align-items:end;gap:12px}.google-heading .eyebrow{margin-bottom:5px}.google-heading h2{margin:0}`],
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
        <article class="result-row" *ngFor="let item of results">
          <button class="result-select" type="button" (click)="select(item)">
            <span class="cover small" [class.no-cover]="!item.cover">
              <img *ngIf="item.cover" [src]="item.cover" [alt]="'Cover: ' + item.title" loading="lazy">
              <span *ngIf="!item.cover">L</span>
            </span>
            <span class="result-copy"><strong>{{item.title}}</strong><small>{{item.author || 'Autor:in unbekannt'}}</small></span>
            <span class="type">{{item.mediaType || 'Medium'}}</span><span class="arrow">→</span>
          </button>
          <a *ngIf="item.catalogUrl" class="result-link" [href]="item.catalogUrl"
            target="_blank" rel="noopener noreferrer">
            Im Litera-Katalog öffnen ↗
          </a>
        </article>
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
        <div class="section-heading recommendation-heading"><div><p class="eyebrow">LUBUKAT</p><h2>Unsere Empfehlungen</h2></div></div>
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
            <details class="match-details" *ngIf="matchFactors(rec).length">
              <summary>Wie gut passt diese Empfehlung?</summary>
              <div class="match-list">
                <div class="match-row" *ngFor="let factor of matchFactors(rec)">
                  <strong>{{factor.label}}</strong><span>{{factor.score | percent:'1.0-0'}} Ähnlichkeit</span>
                  <span class="match-track"><span class="match-fill" [style.width.%]="factor.score * 100"></span></span>
                  <small>{{factor.overlap}}</small>
                </div>
                <div class="match-row" *ngIf="rec.match">
                  <strong>Medienart</strong><span>{{rec.match.sameMediaType ? 'Identisch' : 'Unterschiedlich'}}</span>
                  <small>{{rec.match.sameMediaType ? 'Beide Medien gehören zur gleichen Medienart.' : 'Die Medien haben unterschiedliche Medienarten.'}}</small>
                </div>
              </div>
            </details>
            <a *ngIf="rec.item.catalogUrl" class="catalog-link" [href]="rec.item.catalogUrl"
              target="_blank" rel="noopener noreferrer" (click)="$event.stopPropagation()">
              Im Litera-Katalog öffnen ↗
            </a>
          </article>
        </div>
        <p class="empty" *ngIf="!loading && !recommendations.length && !error">Für dieses Medium wurden keine Empfehlungen gefunden.</p>

        <section class="google-section" *ngIf="googleConfigured || googleLoading || googleError || googleRecommendations.length">
          <div class="google-heading"><div><p class="eyebrow">SEPARATE EXTERNE VORSCHLÄGE</p><h2>Google-Books-Vorschläge</h2></div></div>
          <p class="hint" *ngIf="googleLoading">Google Books sucht weitere passende Bücher …</p>
          <p class="hint" *ngIf="googleError">{{googleError}}</p>
          <article class="google-card" *ngFor="let suggestion of googleRecommendations">
            <img *ngIf="suggestion.thumbnail" class="google-cover" [src]="suggestion.thumbnail" [alt]="'Cover: ' + suggestion.title" loading="lazy">
            <span *ngIf="!suggestion.thumbnail" class="cover small no-cover">L</span>
            <div class="google-copy">
              <h3>{{suggestion.title}}</h3>
              <p>{{suggestion.authors.join(', ') || 'Autor:in unbekannt'}}<span *ngIf="suggestion.publishedDate"> · {{suggestion.publishedDate}}</span></p>
              <p class="description" *ngIf="suggestion.description">{{shortDescription(suggestion.description)}}</p>
              <span class="google-status present" *ngIf="suggestion.availability === 'in_catalog'">Im Katalog vorhanden</span>
              <span class="google-status" *ngIf="suggestion.availability === 'not_in_catalog'">Nicht im Katalog gefunden</span>
              <span class="google-status" *ngIf="suggestion.availability === 'unknown'">Katalogzuordnung nicht sicher</span>
              <a *ngIf="suggestion.catalogMatch?.catalogUrl" class="google-link"
                [href]="suggestion.catalogMatch?.catalogUrl" target="_blank" rel="noopener noreferrer">
                Im Litera-Katalog öffnen ↗
              </a>
              <details class="catalog-diagnostic" *ngIf="suggestion.catalogDiagnostic as diagnostic">
                <summary>Warum keine eindeutige Katalogzuordnung?</summary>
                <p>{{diagnostic.message}}</p>
                <div *ngFor="let check of diagnostic.isbnChecks">
                  <strong>ISBN {{check.isbn}}:</strong> {{check.matchCount}} Treffer
                  <div class="diagnostic-match" *ngFor="let match of check.matches">
                    <strong>{{match.title}}</strong>
                    <small>{{match.author || 'Autor unbekannt'}} · Katalog-ID {{match.id}}<span *ngIf="match.isbn"> · ISBN {{match.isbn}}</span></small>
                  </div>
                </div>
                <div *ngIf="diagnostic.titleAuthorCheck as check">
                  <p><strong>Titel-/Autor-Abgleich:</strong> {{check.matchCount}} Treffer</p>
                  <div class="diagnostic-match" *ngFor="let match of check.matches">
                    <strong>{{match.title}}</strong>
                    <small>{{match.author || 'Autor unbekannt'}} · Katalog-ID {{match.id}}<span *ngIf="match.isbn"> · ISBN {{match.isbn}}</span></small>
                  </div>
                </div>
              </details>
              <a *ngIf="suggestion.infoLink" class="google-link" [href]="suggestion.infoLink"
                target="_blank" rel="noopener noreferrer">Bei Google Books ansehen ↗</a>
            </div>
          </article>
          <p class="empty" *ngIf="!googleLoading && !googleError && googleConfigured && !googleRecommendations.length">
            Google Books hat keine zusätzlichen Vorschläge geliefert.
          </p>
        </section>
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
  googleRecommendations: GoogleBooksSuggestion[] = [];
  googleConfigured = false;
  googleLoading = false;
  googleError = '';
  private selectionVersion = 0;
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
    const version = ++this.selectionVersion;
    this.selected = item; this.results = []; this.loading = true; this.error = ''; this.recommendations = [];
    this.googleRecommendations = []; this.googleConfigured = false; this.googleLoading = true; this.googleError = '';
    const primary = this.catalogApi.recommendations(item.id).then(data => {
      if (version !== this.selectionVersion) return;
      this.selected = data.source; this.recommendations = data.recommendations;
    }).catch(e => {
      if (version === this.selectionVersion)
        this.error = e instanceof Error ? e.message : 'Empfehlungen konnten nicht geladen werden.';
    }).finally(() => {
      if (version === this.selectionVersion) this.loading = false;
    });
    const google = this.catalogApi.googleBooksRecommendations(item.id).then(data => {
      if (version !== this.selectionVersion) return;
      this.googleConfigured = data.configured;
      this.googleRecommendations = data.recommendations;
    }).catch(e => {
      if (version === this.selectionVersion)
        this.googleError = e instanceof Error ? e.message : 'Google-Books-Vorschläge konnten nicht geladen werden.';
    }).finally(() => {
      if (version === this.selectionVersion) this.googleLoading = false;
    });
    await Promise.all([primary, google]);
  }

  shortDescription(value: string) {
    return value.length > 240 ? value.slice(0, 237).trimEnd() + '…' : value;
  }

  reset() {
    this.selectionVersion++;
    this.selected = null; this.recommendations = []; this.googleRecommendations = [];
    this.googleConfigured = false; this.googleLoading = false; this.googleError = '';
    this.results = []; this.error = ''; this.loading = false;
  }

  matchFactors(rec: Recommendation) {
    const labels: Record<string, string> = {
      subjects: 'Schlagwörter', systematics: 'Systematik', description: 'Beschreibung',
      title: 'Titel', interests: 'Interessen', contributors: 'Mitwirkende'
    };
    return Object.entries(rec.match?.details ?? {}).map(([key, detail]) => {
      const values = detail.sharedValues ?? [];
      const terms = detail.sharedTerms ?? [];
      const overlap = values.length
        ? 'Gemeinsam: ' + values.slice(0, 5).join(', ')
        : terms.length
          ? 'Gemeinsame Begriffe: ' + terms.slice(0, 5).join(', ') + (detail.sharedTermCount > 5 ? ' …' : '')
          : 'Keine gemeinsamen Begriffe';
      return { label: labels[key] ?? key, score: detail.score, overlap };
    }).filter(factor => Number.isFinite(factor.score));
  }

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
