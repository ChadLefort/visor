import AppKit
import SwiftUI
import VisorKit

struct MarkdownMentions {
  struct Person: Identifiable {
    let id: String
    let name: String
    let photo: String?
    let markdown: String
  }

  let source: AvatarSource
  let load: (String) async throws -> [Person]
}

extension EnvironmentValues {
  @Entry var markdownMentions: MarkdownMentions?
}

@Observable
final class MentionTyping {
  private(set) var query: MentionQuery?
  private(set) var spot = CGRect.zero
  private(set) var floor: CGFloat = 0
  @ObservationIgnored private weak var textView: LiveMarkdownNSTextView?

  func typed(in textView: LiveMarkdownNSTextView) {
    let caret = textView.selectedRange()

    self.textView = textView
    query =
      MenuKeys.allowsMentions
      ? MentionQuery.find(in: textView.string, selectionStart: caret.location, selectionEnd: NSMaxRange(caret)) : nil

    if let query { place(NSRange(location: query.from, length: 1), in: textView) }
  }

  func moved(in textView: LiveMarkdownNSTextView) {
    if let query, textView.selectedRange() != NSRange(location: query.to, length: 0) { close() }
  }

  func close() { query = nil }

  func choose(_ person: MarkdownMentions.Person) {
    guard let query, let textView else { return }

    let next = MentionQuery.replace(in: textView.string, query: query, with: person.markdown + " ")

    close()
    textView.applyEdit(MarkdownEdit(text: next.text, start: next.cursor, end: next.cursor))
    textView.window?.makeFirstResponder(textView)
  }

  private func place(_ range: NSRange, in textView: NSTextView) {
    guard let layout = textView.layoutManager, let container = textView.textContainer,
      let clip = textView.enclosingScrollView?.contentView
    else { return }

    let glyphs = layout.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
    let origin = textView.textContainerOrigin

    spot = layout.boundingRect(forGlyphRange: glyphs, in: container)
      .offsetBy(dx: origin.x - clip.bounds.minX, dy: origin.y - clip.bounds.minY)
    floor = clip.visibleRect.maxY - clip.bounds.minY
  }
}

private struct MentionSpot: PreferenceKey {
  struct Shown {
    let typing: MentionTyping
    let anchor: Anchor<CGRect>
  }

  static let defaultValue: Shown? = nil

  static func reduce(value: inout Shown?, nextValue: () -> Shown?) { value = value ?? nextValue() }
}

extension View {
  func mentionSpot(_ typing: MentionTyping) -> some View {
    anchorPreference(key: MentionSpot.self, value: .rect(typing.spot)) { anchor in
      typing.query == nil ? nil : MentionSpot.Shown(typing: typing, anchor: anchor)
    }
  }

  func mentionMenu() -> some View {
    overlayPreferenceValue(MentionSpot.self) { shown in
      if let shown, let query = shown.typing.query {
        GeometryReader { area in
          MentionMenu(typing: shown.typing, query: query.query, spot: area[shown.anchor], breadth: area.size.width)
        }
      }
    }
  }
}

private struct MentionMenu: View {
  @Environment(AppModel.self) private var app
  @Environment(\.markdownMentions) private var mentions
  let typing: MentionTyping
  let query: String
  let spot: CGRect
  let breadth: CGFloat
  @State private var found = Resource<[MarkdownMentions.Person]>()
  @State private var chosen = 0
  @State private var height: CGFloat = 0

  private static let width: CGFloat = 340

  var body: some View {
    let people = found.value ?? []

    Group {
      if !people.isEmpty {
        list(people)
          .frame(width: Self.width)
          .composerMenuChrome("People", returns: "insert")
          .fixedSize()
          .shadow(color: .black.opacity(0.18), radius: 14, y: 6)
          .menuKeys(focused: true, count: people.count, chosen: $chosen) {
            typing.choose(people[$0])
          } close: {
            typing.close()
          }
      }
    }
    .onGeometryChange(for: CGFloat.self) {
      $0.size.height
    } action: {
      height = $0
    }
    .offset(x: max(0, min(spot.minX, breadth - Self.width - Space.xs)), y: top)
    .task(id: query) {
      guard let mentions else { return }

      await found.load(after: query.isEmpty ? .zero : LinkSearch.pause, app.client) { _ in
        try await mentions.load(query)
      }
    }
    .onChange(of: people.map(\.id)) { chosen = 0 }
  }

  private var top: CGFloat {
    let below = spot.maxY + Space.xxs
    let room = typing.floor - typing.spot.maxY

    return Space.xxs + height <= room ? below : spot.minY - Space.xxs - height
  }

  private func list(_ people: [MarkdownMentions.Person]) -> some View {
    ScrollViewReader { reader in
      ScrollView {
        VStack(spacing: 2) {
          ForEach(Array(people.enumerated()), id: \.element.id) { index, person in
            Button {
              typing.choose(person)
            } label: {
              HStack(spacing: Space.sm) {
                if let mentions {
                  PersonPhoto(name: person.name, photo: person.photo, source: mentions.source, size: 20)
                }
                Text(person.name).font(ComposerLook.mentionName).foregroundStyle(Palette.text).lineLimit(1)
                Spacer(minLength: 0)
              }
              .composerMenuRow(chosen: index == chosen)
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .id(person.id)
          }
        }
        .padding(ComposerLook.menuInset)
      }
      .onChange(of: chosen) {
        if people.indices.contains(chosen) { reader.scrollTo(people[chosen].id) }
      }
    }
    .frame(maxHeight: 200)
    .fixedSize(horizontal: false, vertical: true)
    .scrollEdgeFades()
  }
}
