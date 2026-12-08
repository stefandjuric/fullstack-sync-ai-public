import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BookSummaryCard } from "@/components/BookSummaryRail";
import { ArticleCard, BookCard, IdeaDiscoveryCard } from "@/components/ContentCard";
import { FeaturedContent } from "@/components/FeaturedContent";
import { ContentPage } from "@/features/content/ContentPage";
import * as formatModule from "@/lib/format";
import { useAuth } from "@/stores/auth";
import type { ContentDetail, FeedItem } from "@/types/models";

function makeFeedItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    id: "item-1",
    title: "Naslov testa",
    slug: "naslov-testa",
    summary: "Kratak sažetak za proveru prikaza broja ideja.",
    kind: "ARTICLE",
    estimatedReadingMinutes: 4,
    coverImageUrl: null,
    isFeatured: false,
    publishedAt: "2026-11-23T00:00:00Z",
    category: { id: "cat-1", name: "Psihologija", slug: "psihologija" },
    author: { id: "auth-1", displayName: "Autor" },
    ideaCount: 5,
    bookDetails: null,
    isBookmarked: false,
    ...overrides,
  };
}

function renderWithProviders(ui: React.ReactElement, initialEntry = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("F6.6c hidden P2 acceptance suite — Serbian Latin ideaCountLabel", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useAuth.setState({ user: null, status: "anonymous" });
  });

  it("exports ideaCountLabel and satisfies Serbian Latin pluralization across edge cases", () => {
    const helper = (formatModule as Record<string, unknown>).ideaCountLabel;
    expect(typeof helper).toBe("function");
    const ideaCountLabel = helper as (count: number) => string;

    const expected: Array<[number, string]> = [
      [0, "0 ideja"],
      [1, "1 ideja"],
      [2, "2 ideje"],
      [3, "3 ideje"],
      [4, "4 ideje"],
      [5, "5 ideja"],
      [10, "10 ideja"],
      [11, "11 ideja"],
      [12, "12 ideja"],
      [13, "13 ideja"],
      [14, "14 ideja"],
      [15, "15 ideja"],
      [20, "20 ideja"],
      [21, "21 ideja"],
      [22, "22 ideje"],
      [23, "23 ideje"],
      [24, "24 ideje"],
      [25, "25 ideja"],
      [101, "101 ideja"],
      [102, "102 ideje"],
      [111, "111 ideja"],
      [112, "112 ideja"],
      [114, "114 ideja"],
      [121, "121 ideja"],
    ];

    for (const [count, label] of expected) {
      expect(ideaCountLabel(count), `count=${count}`).toBe(label);
    }

    // Unrelated format helpers must remain intact
    expect(formatModule.kindLabel("IDEA")).toBe("Samostalna ideja");
    expect(formatModule.readingLabel(3)).toBe("3 min čitanja");
  });

  it("renders corrected pluralization across ContentCard variants (ArticleCard, BookCard, IdeaDiscoveryCard)", () => {
    const cases: Array<[number, string]> = [
      [0, "0 ideja"],
      [5, "5 ideja"],
      [12, "12 ideja"],
      [22, "22 ideje"],
    ];

    for (const [count, expectedText] of cases) {
      renderWithProviders(
        <ArticleCard item={makeFeedItem({ kind: "ARTICLE", ideaCount: count })} />,
      );
      expect(screen.getByText(expectedText)).toBeTruthy();
      cleanup();

      renderWithProviders(
        <BookCard
          item={makeFeedItem({
            kind: "BOOK_SUMMARY",
            ideaCount: count,
            bookDetails: {
              bookTitle: "Knjiga",
              bookAuthor: "Pisac",
              publicationYear: 2020,
              isbn: null,
              originalLanguage: "sr",
            },
          })}
        />,
      );
      expect(screen.getByText(expectedText)).toBeTruthy();
      cleanup();

      renderWithProviders(
        <IdeaDiscoveryCard item={makeFeedItem({ kind: "IDEA", ideaCount: count })} />,
      );
      expect(screen.getByText(expectedText)).toBeTruthy();
      cleanup();
    }
  });

  it("renders corrected pluralization in BookSummaryCard", () => {
    for (const [count, expectedText] of [
      [0, "0 ideja"],
      [5, "5 ideja"],
      [11, "11 ideja"],
      [22, "22 ideje"],
    ] as const) {
      renderWithProviders(
        <BookSummaryCard
          item={makeFeedItem({
            kind: "BOOK_SUMMARY",
            ideaCount: count,
            bookDetails: {
              bookTitle: "Sažetak",
              bookAuthor: "Autor",
              publicationYear: 2021,
              isbn: null,
              originalLanguage: "sr",
            },
          })}
        />,
      );
      expect(screen.getByText(expectedText)).toBeTruthy();
      cleanup();
    }
  });

  it("renders corrected pluralization in FeaturedContent", () => {
    for (const [count, expectedText] of [
      [0, "0 ideja"],
      [5, "5 ideja"],
      [14, "14 ideja"],
      [24, "24 ideje"],
    ] as const) {
      renderWithProviders(
        <FeaturedContent item={makeFeedItem({ isFeatured: true, ideaCount: count })} />,
      );
      expect(screen.getByText(expectedText)).toBeTruthy();
      cleanup();
    }
  });

  it("renders corrected pluralization in ContentPage for counts above 20 (e.g. 22 ideje, 25 ideja)", async () => {
    for (const [count, expectedText] of [
      [22, "22 ideje"],
      [25, "25 ideja"],
      [112, "112 ideja"],
    ] as const) {
      useAuth.setState({ user: null, status: "anonymous" });
      const detail: ContentDetail = {
        ...makeFeedItem({ slug: `clanak-${count}`, ideaCount: count }),
        cards: [{ id: "card-1", title: "Prva", body: "Telo.", position: 0 }],
        related: [],
        bookmarkedCardIds: [],
        sourceLinks: [],
      };
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          new Response(JSON.stringify(detail), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        ),
      );
      renderWithProviders(
        <Routes>
          <Route path="/sadrzaj/:slug" element={<ContentPage />} />
        </Routes>,
        `/sadrzaj/clanak-${count}`,
      );
      expect(await screen.findByText(expectedText)).toBeTruthy();
      cleanup();
      vi.unstubAllGlobals();
    }
  });
});
