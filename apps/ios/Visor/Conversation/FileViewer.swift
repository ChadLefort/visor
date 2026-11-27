import AVKit
import PDFKit
import QuickLook
import SwiftUI
import VisorKit

struct OpenedFile: Identifiable {
  let file: UploadedFile.Listed
  let url: URL

  var id: String { file.id }
}

struct FileViewer: View {
  @Environment(\.dismiss) private var dismiss
  let opened: OpenedFile

  var body: some View {
    NavigationStack {
      content
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .screenBackground()
        .navigationTitle(opened.file.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(Palette.bg, for: .navigationBar)
        .toolbar {
          ToolbarItem(placement: .topBarLeading) {
            Button("Close", systemImage: "xmark") { dismiss() }
          }
          ToolbarItem(placement: .topBarTrailing) {
            ShareLink(item: opened.url)
          }
        }
    }
    .tint(Palette.accent)
  }

  @ViewBuilder
  private var content: some View {
    switch opened.file.kind {
    case .audio: AudioFileView(file: opened.file, url: opened.url)
    case .video: VideoFileView(url: opened.url)
    case .image: Pictures(pictures: [.served(opened.file.source)])
    case .document:
      if opened.url.pathExtension.lowercased() == "pdf" {
        PDFFileView(url: opened.url)
      } else if let text = Self.text(opened.url) {
        ScrollView([.vertical, .horizontal]) {
          ShikiCodeText(text: text, path: opened.file.name, fontSize: 14)
            .textSelection(.enabled)
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
      } else {
        QuickLookFile(url: opened.url)
      }
    }
  }

  // Text the phone can read, up to a size a scrolling view draws comfortably.
  private static func text(_ url: URL) -> String? {
    guard let data = try? Data(contentsOf: url), data.count <= 1_000_000, !data.contains(0) else { return nil }

    return String(data: data, encoding: .utf8)
  }
}

private struct AudioFileView: View {
  let file: UploadedFile.Listed
  let url: URL
  @State private var playback = ClipPlayback()
  @State private var loadedURL: URL?
  @State private var failure: String?

  var body: some View {
    VStack(spacing: 28) {
      Spacer()

      Image(systemName: "waveform")
        .font(.system(size: 54, weight: .semibold))
        .foregroundStyle(Palette.accent)
        .frame(width: 132, height: 132)
        .background(Palette.accentSoft, in: .rect(cornerRadius: 32))

      VStack(spacing: 4) {
        Text(file.name).font(.title3.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(2)
        Text(file.size).font(.subheadline).foregroundStyle(Palette.muted)
      }
      .multilineTextAlignment(.center)

      VStack(spacing: 6) {
        Slider(
          value: Binding(get: { playback.position }, set: { playback.seek($0) }),
          in: 0...max(playback.duration, 0.1)
        )
        .tint(Palette.accent)

        HStack {
          Text(MediaKind.clock(playback.position))
          Spacer()
          Text("-" + MediaKind.clock(max(playback.duration - playback.position, 0)))
        }
        .font(.mono(12))
        .monospacedDigit()
        .foregroundStyle(Palette.muted)
      }
      .padding(.horizontal, 28)

      HStack(spacing: 44) {
        Button("Back 15 seconds", systemImage: "gobackward.15") { playback.seek(playback.position - 15) }
          .font(.system(size: 26))
          .foregroundStyle(Palette.text)

        Button {
          Task {
            do {
              try await playback.toggle {
                let data = try await Self.readBytes(url)

                loadedURL = url

                return data
              }
              failure = nil
            } catch {
              failure = "This audio didn't play."
            }
          }
        } label: {
          Image(systemName: playback.isPlaying ? "pause.fill" : "play.fill")
            .font(.system(size: 30, weight: .bold))
            .foregroundStyle(Palette.onAccent)
            .frame(width: 76, height: 76)
            .background(Palette.accent, in: .circle)
        }
        .accessibilityLabel(playback.isPlaying ? "Pause \(file.name)" : "Play \(file.name)")

        Button("Ahead 15 seconds", systemImage: "goforward.15") { playback.seek(playback.position + 15) }
          .font(.system(size: 26))
          .foregroundStyle(Palette.text)
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.plain)

      if let failure { Text(failure).font(.footnote).foregroundStyle(Palette.red) }

      Spacer()
      Spacer()
    }
    .padding(20)
    .task(id: url) {
      guard loadedURL != url else { return }

      do {
        let data = try await Self.readBytes(url)

        guard !Task.isCancelled, loadedURL != url else { return }

        try playback.load(data)
        loadedURL = url
        failure = nil
      } catch is CancellationError {
        return
      } catch {
        failure = "This audio didn't load."
      }
    }
    .onDisappear { playback.pause() }
  }

  private nonisolated static func readBytes(_ url: URL) async throws -> Data {
    try await Task.detached { try Data(contentsOf: url) }.value
  }
}

private struct VideoFileView: View {
  let url: URL
  @State private var player: AVPlayer?

  var body: some View {
    VideoPlayer(player: player)
      .onAppear {
        try? AudioSession.start(.video)
        player = AVPlayer(url: url)
        player?.play()
      }
      .onDisappear {
        player?.pause()
        AudioSession.end(.video)
      }
  }
}

private struct PDFFileView: UIViewRepresentable {
  let url: URL

  func makeUIView(context: Context) -> PDFView {
    let view = PDFView()

    view.autoScales = true
    view.backgroundColor = UIColor(Palette.bg)
    view.document = PDFDocument(url: url)

    return view
  }

  func updateUIView(_ view: PDFView, context: Context) {}
}

private struct QuickLookFile: UIViewControllerRepresentable {
  let url: URL

  func makeUIViewController(context: Context) -> QLPreviewController {
    let controller = QLPreviewController()

    controller.dataSource = context.coordinator

    return controller
  }

  func updateUIViewController(_ controller: QLPreviewController, context: Context) {}

  func makeCoordinator() -> Coordinator { Coordinator(url: url) }

  final class Coordinator: NSObject, QLPreviewControllerDataSource {
    let url: URL

    init(url: URL) { self.url = url }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> any QLPreviewItem {
      url as NSURL
    }
  }
}
