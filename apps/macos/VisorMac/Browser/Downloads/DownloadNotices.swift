import AppKit
import SwiftUI
import VisorKit

struct DownloadNotices: View {
  let downloads: BrowserDownloads

  var body: some View {
    ForEach(downloads.shown) { download in
      HStack(spacing: Space.sm) {
        Text(download.line)
          .lineLimit(2)
          .truncationMode(.middle)
          .help(download.line)
          .frame(maxWidth: .infinity, alignment: .leading)

        actions(download)
      }
      .browserStatusLine()
      .accessibilityElement(children: .contain)
    }
  }

  @ViewBuilder
  private func actions(_ download: PageDownload) -> some View {
    switch download.state {
    case .asking:
      Button("Don't Save") { downloads.decline(download.id) }.buttonStyle(BoardButtonStyle())
      Button("Save") { downloads.save(download.id) }.buttonStyle(BoardButtonStyle())
    case .running(let progress):
      if let progress {
        ProgressView(value: progress).tint(Palette.accent).frame(width: 120).accessibilityLabel("Downloaded")
      } else {
        LoadingRing(size: .small)
      }

      Button("Cancel") { downloads.cancel(download.id) }.buttonStyle(BoardButtonStyle())
    case .saved(let file):
      Button("Show in Finder", systemImage: "folder") { NSWorkspace.shared.activateFileViewerSelecting([file]) }
        .buttonStyle(BoardButtonStyle())
      dismiss(download)
    case .failed: dismiss(download)
    }
  }

  private func dismiss(_ download: PageDownload) -> some View {
    Button("Dismiss", systemImage: "xmark") { downloads.dismiss(download.id) }
      .labelStyle(.iconOnly)
      .buttonStyle(BoardButtonStyle())
      .hint("Dismiss")
  }
}

extension View {
  func browserStatusLine() -> some View {
    font(.system(size: 12.5))
      .foregroundStyle(Palette.text)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.xs)
      .background(Palette.accentSoft, in: .rect(cornerRadius: Space.xs))
      .overlay { RoundedRectangle(cornerRadius: Space.xs).strokeBorder(Palette.borderSubtle) }
      .padding(.horizontal, Space.floatInset)
      .padding(.top, Space.xs)
  }
}
