import AppKit
import SwiftUI
import VisorKit

struct PickCards: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var conversation: ConversationModel?
  @Environment(\.mediaClient) private var mediaClient
  @Environment(\.pictureMessageID) private var messageID
  let picks: [MessagePick.Attached]

  var body: some View {
    let shots = picks.compactMap { $0.image.map(Picture.attached) }

    VStack(alignment: .leading, spacing: Space.xs) {
      ForEach(Array(picks.enumerated()), id: \.offset) { index, item in
        PickCard(item: item, messageID: messageID) { anchorView in
          let shotIndex = picks.prefix(index).count { $0.image != nil }

          PictureLightbox.shared.open(
            pictures: shots, selection: shotIndex, conversation: conversation, messageID: messageID,
            client: mediaClient.client(or: app.client), sourceView: anchorView, cornerRadius: Space.xs)
        }
      }
    }
    .padding(.top, Space.sm)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Picked from the browser")
  }
}

private struct PickCard: View {
  private static let shot = CGSize(width: 112, height: 64)
  let item: MessagePick.Attached
  let messageID: String?
  let openImage: (NSView?) -> Void
  @State private var open = false
  @State private var anchor = PictureAnchorBox()

  var body: some View {
    let pick = item.pick
    let details = pick.parsedDetails

    HStack(alignment: .top, spacing: Space.sm) {
      thumbnail(pick)

      VStack(alignment: .leading, spacing: 2) {
        Text(pick.displayTitle)
          .font(pick.isElement ? .mono(13, weight: .semibold) : .system(size: 13, weight: .semibold))
          .foregroundStyle(Palette.text)
          .lineLimit(1)

        meta(pick, framework: details.framework)

        Text(pick.displayPage).font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1)

        if pick.isElement {
          DisclosureGroup(isExpanded: $open) {
            PickDetails(details: details)
          } label: {
            Text("Details").font(.system(size: 12, weight: .medium)).foregroundStyle(open ? Palette.text : Palette.dim)
          }
          .foldsFromLabel()
          .padding(.top, Space.xxs)
        }
      }
      .padding(.top, 2)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(Space.xs)
    .frame(maxWidth: 560, alignment: .leading)
    .background(Palette.panelDark, in: .rect(cornerRadius: Space.rowRadius))
    .overlay { RoundedRectangle(cornerRadius: Space.rowRadius).strokeBorder(Palette.borderSubtle) }
    .itemActions {
      Button("Copy page address", systemImage: "link") { Clipboard.copy(pick.page) }

      if let selector = pick.selector, pick.isElement {
        Button("Copy selector", systemImage: "chevron.left.forwardslash.chevron.right") { Clipboard.copy(selector) }
      }
    }
  }

  @ViewBuilder
  private func thumbnail(_ pick: MessagePick) -> some View {
    let frame = RoundedRectangle(cornerRadius: Space.xs)

    if let image = item.image {
      let picture = Picture.attached(image)

      Button {
        openImage(anchor.view)
      } label: {
        PictureView(picture: picture, box: Self.shot, fill: true)
          .frame(width: Self.shot.width, height: Self.shot.height, alignment: .leading)
          .background(Palette.bg)
          .clipShape(frame)
          .overlay { frame.strokeBorder(Palette.border) }
          .contentShape(frame)
          .pictureThumbnailAnchor(messageID: messageID, picture: picture, cornerRadius: Space.xs, box: anchor)
      }
      .buttonStyle(.plain)
      .pointerStyle(.zoomIn)
      .hint("Open the screenshot of \(pick.displayTitle)")
    } else {
      Image(systemName: "display")
        .font(.system(size: 18))
        .foregroundStyle(Palette.dim)
        .frame(width: Self.shot.width, height: Self.shot.height)
        .background(Palette.bg, in: frame)
        .overlay { frame.strokeBorder(Palette.border) }
        .accessibilityHidden(true)
    }
  }

  @ViewBuilder
  private func meta(_ pick: MessagePick, framework: String?) -> some View {
    let parts = pick.isElement ? [pick.fileName, framework].compactMap(\.self) : ["Whole page"]

    if !parts.isEmpty {
      HStack(spacing: Space.xxs + 1) {
        ForEach(Array(parts.enumerated()), id: \.offset) { index, part in
          if index > 0 { Text("·").foregroundStyle(Palette.dim) }

          Text(part).font(index == 0 && pick.isElement && pick.fileName != nil ? .mono(12) : .system(size: 12))
        }
      }
      .foregroundStyle(Palette.muted)
      .lineLimit(1)
    }
  }
}

private struct PickDetails: View {
  let details: MessagePick.Details

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Grid(alignment: .topLeading, horizontalSpacing: Space.sm, verticalSpacing: Space.xxs + 2) {
        ForEach(Array(details.visibleRows.enumerated()), id: \.offset) { _, row in
          GridRow {
            Text(row.displayLabel).font(.system(size: 12)).foregroundStyle(Palette.dim).gridColumnAlignment(.leading)

            Group {
              if let styles = row.styleLines {
                VStack(alignment: .leading, spacing: 1) {
                  ForEach(Array(styles.enumerated()), id: \.offset) { Text($1) }
                }
                .font(.mono(11))
              } else {
                Text(row.value).font(row.isMonospaced ? .mono(11) : .system(size: 12))
              }
            }
            .foregroundStyle(Palette.muted)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
          }
        }
      }

      if let html = details.html, !html.isEmpty {
        ScrollView(.horizontal) {
          Text(html).font(.mono(11)).foregroundStyle(Palette.muted).textSelection(.enabled).padding(Space.xs)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .scrollEdgeFades(.horizontal)
        .background(Palette.bg, in: .rect(cornerRadius: Space.xs))
      }
    }
  }
}
