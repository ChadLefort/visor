import SwiftUI
import VisorKit

struct NeedsPopover: View {
  private static let width: CGFloat = 440
  private static let maxListHeight: CGFloat = 448

  @Environment(AppModel.self) private var app
  let rows: [NeedRow]
  let close: () -> Void
  @State private var highlighted: String?

  var body: some View {
    let groups = Self.grouped(rows)
    let ordered = groups.flatMap(\.rows)

    VStack(alignment: .leading, spacing: 0) {
      PopoverHeading("Needs you", note: "\(rows.count)")
        .padding(.horizontal, Space.xs)
        .padding(.top, Space.xs)
        .padding(.bottom, Space.xxs)

      Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

      ScrollViewReader { proxy in
        ScrollView {
          VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(groups.enumerated()), id: \.element.id) { index, group in
              if index > 0 { PopoverSeparator() }

              if groups.count > 1 {
                PopoverHeading(group.title, note: "\(group.rows.count)")
              }

              ForEach(group.rows) { row in
                NeedsPopoverRow(
                  row: row, provider: provider(for: row), highlighted: highlighted == row.id
                ) {
                  open(row)
                }
                .id(row.id)
              }
            }
          }
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxHeight: Self.maxListHeight)
        .fixedSize(horizontal: false, vertical: true)
        .scrollEdgeFades()
        .onChange(of: highlighted) { _, target in
          guard let target else { return }

          withAnimation(DeskMotion.hover) { proxy.scrollTo(target, anchor: .center) }
        }
      }

      Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

      footer
    }
    .frame(width: Self.width)
    .background(PopoverSurface.fill)
    .vimArea(.popover, dims: false)
    .popoverKeys(
      ordered.map(\.id), highlighted: $highlighted, vim: true, close: close,
      choose: { id in
        if let row = ordered.first(where: { $0.id == id }) { open(row) }
      })
  }

  private var footer: some View {
    Button {
      close()
      app.show(Place.needs.path)
    } label: {
      HStack(spacing: Space.xs) {
        Image(systemName: Place.needs.symbol)
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(Palette.accent)
        Text("Open Needs you")
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(Palette.accent)
        Spacer(minLength: 0)
        Image(systemName: "chevron.right")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, Space.md)
      .frame(height: 40)
      .rowHighlight()
    }
    .buttonStyle(.plain)
  }

  private func open(_ row: NeedRow) {
    close()
    app.showNeed(row)
  }

  private func provider(for row: NeedRow) -> String? {
    guard row.instance == nil, let key = row.conversation else { return nil }

    return app.dashboard?.conversation(key)?.provider
  }

  private struct Group: Identifiable {
    let id: String
    let title: String
    let rows: [NeedRow]
  }

  private static func grouped(_ rows: [NeedRow]) -> [Group] {
    var groups: [Group] = []

    for row in rows {
      let bucket = Self.bucket(for: row)

      if let last = groups.last, last.id == bucket.id {
        groups[groups.count - 1] = Group(id: last.id, title: last.title, rows: last.rows + [row])
      } else {
        groups.append(Group(id: bucket.id, title: bucket.title, rows: [row]))
      }
    }

    return groups
  }

  private static func bucket(for row: NeedRow) -> (id: String, title: String) {
    if row.need == .event || row.need == .todo { return ("coming-up", "Coming up") }

    if row.conversation != nil || row.linkedKey != nil { return ("waiting", "Waiting on you") }

    return ("handoffs", "Reviews & handoffs")
  }
}

private struct NeedsPopoverRow: View {
  let row: NeedRow
  let provider: String?
  let highlighted: Bool
  let action: () -> Void
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    Button(action: action) {
      HStack(spacing: Space.sm) {
        HStack(spacing: 5) {
          NeedIcon(row: row)
          if let provider { ProviderMark(provider: provider, size: 12) }
        }
        .fixedSize()

        VStack(alignment: .leading, spacing: 2) {
          headline
            .font(.system(size: 13.5))
            .foregroundStyle(Palette.text)
            .lineLimit(1)

          if let detail, !detail.isEmpty {
            Text(detail)
              .font(.system(size: 12))
              .foregroundStyle(Palette.dim)
              .lineLimit(1)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        if let instance = row.instance { InstanceBadge(instance: instance, size: 16) }

        if let ref = row.ref, !ref.isEmpty {
          Text(ref)
            .font(.mono(12))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
            .fixedSize()
        }
      }
      .padding(.horizontal, Space.md)
      .padding(.vertical, 7)
      .frame(minHeight: detail == nil ? 38 : 48)
      .rowHighlight(chosen: highlighted, focused: highlighted && vimFocus.showsRing)
    }
    .buttonStyle(.plain)
    .needMenu(row)
    .help(row.detail.isEmpty ? row.title : "\(row.title)\n\(row.detail)")
    .accessibilityElement(children: .combine)
  }

  private var stateWord: String? {
    if let action = row.needAction, !action.isEmpty { return action }

    switch row.need {
    case .approval: return "Needs approval"
    case .blocked: return "Blocked"
    case .question: return "Question"
    case .completed: return "Finished"
    case .other: return row.detail == "Replied" ? "Replied" : nil
    case .event, .todo, .review: return nil
    }
  }

  private var headline: Text {
    guard let state = stateWord else { return Text(row.title) }

    return Text("\(Text(state).fontWeight(.semibold)) \(row.title)")
  }

  private var detail: String? {
    if let reason = row.needReason, !reason.isEmpty { return reason }

    guard !row.detail.isEmpty, row.detail != stateWord else { return nil }

    return row.detail
  }
}
