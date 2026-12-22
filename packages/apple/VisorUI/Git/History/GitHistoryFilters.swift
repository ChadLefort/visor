import SwiftUI
import VisorKit

struct GitHistorySearch: View {
  @Environment(AppModel.self) private var app
  let git: GitModel
  let client: VisorClient?
  private var queries: QueryStore? { client.map { app.queries(for: $0) } }
  @Binding var text: String
  @State private var pickingAuthors = false
  #if os(macOS)
    @FocusState private var typing: Bool
  #endif

  var body: some View {
    searchRow
      .labelStyle(.iconOnly)
      .buttonStyle(GitSearchButtonStyle())
      .task(id: text) {
        try? await Task.sleep(for: .milliseconds(300))

        if !Task.isCancelled { await git.search(text, queries) }
      }
      #if !os(macOS)
        .sheet(isPresented: $pickingAuthors) { GitAuthorsSheet(git: git, client: client) }
      #endif
  }

  #if os(macOS)
    private var searchRow: some View {
      HStack(spacing: Space.xs) {
        Image(systemName: "magnifyingglass")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
          .accessibilityHidden(true)

        TextField("Search by SHA, message or author", text: $text)
          .textFieldStyle(.plain)
          .font(.system(size: 13.5))
          .focused($typing)
          .verbatimInput()
          .submitLabel(.search)
          .accessibilityAddTraits(.isSearchField)
          .accessibilityIdentifier("git-history-search")

        VimFieldBadge(focused: typing)

        if !text.isEmpty {
          Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
            .labelStyle(.iconOnly)
            .hint("Clear search")
            .buttonStyle(.plain)
            .foregroundStyle(Palette.dim)
        }

        accessories
      }
      .padding(.vertical, Space.xs)
      .frame(minHeight: 36)
      .vimFieldChrome(focused: typing, in: RoundedRectangle(cornerRadius: Space.xs, style: .continuous), badge: nil)
      .overlay(alignment: .bottom) { SidebarDivider() }
    }
  #else
    private var searchRow: some View {
      SearchField("Search by SHA, message or author", text: $text, identifier: "git-history-search") {
        accessories
      }
    }
  #endif

  @ViewBuilder
  private var accessories: some View {
    if let found = git.found {
      Text(found.total == 0 ? "No matches" : "\(git.matchIndex + 1) of \(found.total)")
        .font(.caption.monospacedDigit())
        .foregroundStyle(Palette.muted)
        .accessibilityIdentifier("git-search-count")

      Button("Previous match", systemImage: "chevron.up") { step(by: -1) }
        .disabled(found.matches.isEmpty)
        .hint("Previous match")
      Button("Next match", systemImage: "chevron.down") { step(by: 1) }
        .disabled(found.matches.isEmpty)
        .hint("Next match")
    }

    Button("Authors", systemImage: git.authors.isEmpty ? "person.2" : "person.2.fill") { pickingAuthors = true }
      .accessibilityIdentifier("git-authors")
      .hint("Authors")
      #if os(macOS)
        .anchoredPopover(isPresented: $pickingAuthors, arrowEdge: .bottom) { GitAuthorsSheet(git: git, client: client) }
      #endif
  }

  private func step(by offset: Int) { Task { await git.step(by: offset, queries) } }
}

struct GitFilterChips: View {
  @Environment(AppModel.self) private var app
  let git: GitModel
  let client: VisorClient?
  private var queries: QueryStore? { client.map { app.queries(for: $0) } }

  var body: some View {
    ScrollView(.horizontal) {
      HStack(spacing: 6) {
        let hiding = git.filters.hideOthers

        Button("Hide others", systemImage: hiding ? "checkmark" : "eye.slash") {
          Task { await git.hideOthers(!hiding, queries) }
        }
        .buttonStyle(GitChipStyle(selected: hiding))
        .accessibilityAddTraits(hiding ? .isSelected : [])

        ForEach(git.filters.focus, id: \.self) { branch in
          chip("Focus", branch) { await git.toggle(focus: branch, queries) }
        }

        ForEach(git.authors) { author in
          chip("Author", author.name, avatar: author) { await git.toggle(author: author, queries) }
        }
      }
      .font(.caption)
    }
    .scrollIndicators(.hidden)
    .scrollEdgeFades(.horizontal)
  }

  private func chip(
    _ kind: String, _ name: String, avatar: GitPerson? = nil, remove: @escaping () async -> Void
  ) -> some View {
    Button {
      Task { await remove() }
    } label: {
      HStack(spacing: 4) {
        Text(kind).foregroundStyle(Palette.dim)
        if let avatar { GitAuthorAvatar(author: avatar, size: 16) }
        Text(name).font(.mono(11)).lineLimit(1).truncationMode(.middle)
        Image(systemName: "xmark").font(.caption2)
      }
    }
    .buttonStyle(GitChipStyle())
    .accessibilityLabel("Remove \(kind.lowercased()) \(name)")
  }
}

struct GitAuthorsSheet: View {
  @Environment(AppModel.self) private var app
  let git: GitModel
  let client: VisorClient?
  private var queries: QueryStore? { client.map { app.queries(for: $0) } }
  @Environment(\.dismiss) private var dismiss
  @State private var query = ""
  @State private var authors: [GitPerson] = []
  @State private var cursor: String?
  @State private var ended = false
  #if os(macOS)
    @State private var keyed: GitPerson.ID?
  #endif

  #if os(macOS)
    var body: some View {
      VStack(spacing: 0) {
        PopoverSearchField(prompt: "Search authors", text: $query)

        PopoverPanel(width: PopoverWidth.rich) {
          PopoverHeading("Authors")

          ForEach(authors) { author in
            PopoverRow(
              author.name, detail: author.email, selected: git.authors.contains(author), highlighted: keyed == author.id
            ) {
              toggle(author)
            } lead: {
              GitAuthorAvatar(author: author, size: 20)
            }
            .onAppear { if author == authors.last { Task { await more() } } }
          }
        }
      }
      .popoverKeys(authors.map(\.id), highlighted: $keyed) { id in
        if let author = authors.first(where: { $0.id == id }) { toggle(author) }
      }
      .task(id: query) { await restart() }
    }

    private func toggle(_ author: GitPerson) {
      Task { await git.toggle(author: author, queries) }
    }
  #else
    var body: some View {
      NavigationStack {
        List(authors) { author in
          Button {
            Task { await git.toggle(author: author, queries) }
          } label: {
            HStack(spacing: 10) {
              GitAuthorAvatar(author: author, size: 28)

              VStack(alignment: .leading, spacing: 2) {
                Text(author.name).foregroundStyle(Palette.text)
                Text(author.email).font(.caption).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.tail)
              }

              Spacer()

              if git.authors.contains(author) { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
            }
          }
          .onAppear { if author == authors.last { Task { await more() } } }
        }
        .searchBar { SearchField("Search authors", text: $query) }
        .task(id: query) { await restart() }
        .navigationTitle("Authors")
        .inlineBarTitle()
        .barItems {
          ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
        }
      }
    }
  #endif

  private func restart() async {
    try? await Task.sleep(for: .milliseconds(200))

    guard !Task.isCancelled else { return }

    authors = []
    cursor = nil
    ended = false
    await more()
  }

  private func more() async {
    guard let client, !ended else { return }

    let page = try? await client.gitAuthors(git.target, query: query, cursor: cursor)

    authors += page?.authors ?? []
    cursor = page?.cursor
    ended = page?.cursor == nil
  }
}

private struct GitChipStyle: ButtonStyle {
  var selected = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .labelStyle(.titleAndIcon)
      .foregroundStyle(selected ? Palette.accent : Palette.text)
      .padding(.horizontal, 10)
      .frame(height: 32)
      .background(Capsule().fill(selected ? Palette.accentSoft : Palette.panel))
      .overlay(Capsule().strokeBorder(selected ? Palette.accent.opacity(0.5) : Palette.border))
      .opacity(configuration.isPressed ? 0.6 : 1)
      .frame(minHeight: 44)
      .contentShape(.rect)
  }
}

private struct GitSearchButtonStyle: ButtonStyle {
  @Environment(\.isEnabled) private var isEnabled

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .foregroundStyle(isEnabled ? Palette.accent : Palette.dim)
      .opacity(configuration.isPressed ? 0.5 : 1)
      #if os(macOS)
        .frame(minWidth: 24, minHeight: 24)
      #else
        .frame(minWidth: 44, minHeight: 44)
      #endif
      .contentShape(.rect)
  }
}
