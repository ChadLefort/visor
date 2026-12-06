import SwiftUI
import VisorKit

struct PickCards: View {
  @Environment(\.mediaClient) private var mediaClient
  let picks: [MessagePick.Attached]
  @State private var opened: Opened?

  private struct Opened: Identifiable {
    let index: Int
    var id: Int { index }
  }

  var body: some View {
    let shots = picks.compactMap { $0.image.map(Picture.attached) }

    VStack(alignment: .leading, spacing: 8) {
      ForEach(Array(picks.enumerated()), id: \.offset) { index, item in
        PickCard(item: item) { opened = Opened(index: shotIndex(for: index)) }
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Picked from the browser")
    .fullScreenCover(item: $opened) {
      PictureViewer(pictures: shots, selection: $0.index).environment(\.mediaClient, mediaClient)
    }
  }

  private func shotIndex(for pickIndex: Int) -> Int {
    picks.prefix(pickIndex).count { $0.image != nil }
  }
}

private struct PickCard: View {
  private static let thumbnail = CGSize(width: 84, height: 52)
  let item: MessagePick.Attached
  let openImage: () -> Void

  var body: some View {
    let pick = item.pick
    let details = pick.parsedDetails

    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .top, spacing: 10) {
        thumbnail(for: pick)

        VStack(alignment: .leading, spacing: 2) {
          Text(pick.displayTitle)
            .font(pick.isElement ? .mono(13, weight: .medium) : .subheadline.weight(.semibold))
            .foregroundStyle(Palette.text)
            .lineLimit(1)

          PickMeta(pick: pick, framework: details.framework)

          Text(pick.displayPage)
            .font(.caption)
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
        }

        Spacer(minLength: 0)
      }

      if pick.isElement { PickDetails(details: details) }
    }
    .padding(10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panelDark, in: .rect(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.borderSubtle))
  }

  @ViewBuilder
  private func thumbnail(for pick: MessagePick) -> some View {
    if let image = item.image {
      Button(action: openImage) {
        PictureView(picture: .attached(image), box: Self.thumbnail, fill: true)
          .frame(width: Self.thumbnail.width, height: Self.thumbnail.height, alignment: .leading)
          .background(Palette.bg)
          .clipShape(.rect(cornerRadius: 8))
          .overlay(RoundedRectangle(cornerRadius: 8).stroke(Palette.border))
          .contentShape(.rect(cornerRadius: 8))
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Open the screenshot of \(pick.displayTitle)")
    } else {
      Image(systemName: "display")
        .font(.system(size: 16))
        .foregroundStyle(Palette.dim)
        .frame(width: 84, height: 52)
        .background(Palette.bg, in: .rect(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Palette.border))
        .accessibilityHidden(true)
    }
  }
}

private struct PickMeta: View {
  let pick: MessagePick
  let framework: String?

  var body: some View {
    if pick.isElement {
      if let fileName = pick.fileName, let framework {
        HStack(spacing: 5) {
          Text(fileName).font(.mono(12)).lineLimit(1)
          Text("·").foregroundStyle(Palette.dim)
          Text(framework).font(.caption).lineLimit(1).layoutPriority(1)
        }
        .foregroundStyle(Palette.muted)
      } else if let fileName = pick.fileName {
        Text(fileName).font(.mono(12)).foregroundStyle(Palette.muted).lineLimit(1)
      } else if let framework {
        Text(framework).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
      }
    } else {
      Text("Whole page").font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
    }
  }
}

private struct PickDetails: View {
  let details: MessagePick.Details
  @State private var open = false

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Button {
        withAnimation(.snappy) { open.toggle() }
      } label: {
        HStack(spacing: 4) {
          Image(systemName: open ? "chevron.down" : "chevron.right")
            .font(.caption2.weight(.semibold))
          Text("Details")
            .font(.caption.weight(.medium))
        }
        .foregroundStyle(open ? Palette.text : Palette.dim)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      if open {
        Divider().overlay(Palette.borderSubtle)

        if !details.visibleRows.isEmpty {
          VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(details.visibleRows.enumerated()), id: \.offset) { _, row in
              VStack(alignment: .leading, spacing: 2) {
                Text(row.displayLabel)
                  .font(.caption)
                  .foregroundStyle(Palette.dim)

                if let styles = row.styleLines {
                  VStack(alignment: .leading, spacing: 1) {
                    ForEach(Array(styles.enumerated()), id: \.offset) { _, style in
                      Text(style)
                    }
                  }
                  .font(.mono(11))
                  .foregroundStyle(Palette.muted)
                  .textSelection(.enabled)
                  .fixedSize(horizontal: false, vertical: true)
                } else {
                  Text(row.value)
                    .font(row.isMonospaced ? .mono(11) : .caption)
                    .foregroundStyle(Palette.muted)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                }
              }
            }
          }
        }

        if let html = details.html, !html.isEmpty {
          Text(html)
            .font(.mono(11))
            .foregroundStyle(Palette.muted)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(8)
            .background(Palette.bg, in: .rect(cornerRadius: 8))
        }
      }
    }
  }
}
