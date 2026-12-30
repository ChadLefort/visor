import AVKit
import SwiftUI
import VisorKit

struct OpenedFile: Identifiable {
  let file: UploadedFile.Listed
  let url: URL

  var id: String { file.id }
}

struct FileViewer: View {
  #if !os(macOS)
    @Environment(\.dismiss) private var dismiss
  #endif
  let opened: OpenedFile

  var body: some View {
    #if os(macOS)
      DeskSheet(opened.file.name, subtitle: opened.file.size, width: 860) {
        content.frame(maxWidth: .infinity).frame(height: opened.file.kind == .audio ? 320 : 460)
      } actions: {
        ShareLink(item: opened.url)
      }
    #else
      NavigationStack {
        content
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .screenBackground()
          .navigationTitle(opened.file.name)
          .inlineBarTitle()
          .barBackground(Palette.bg)
          .toolbar {
            ToolbarItem(placement: .barClose) {
              Button("Close", systemImage: "xmark") { dismiss() }
            }
            ToolbarItem(placement: .barTrailing) {
              ShareLink(item: opened.url)
            }
          }
      }
      .tint(Palette.accent)
    #endif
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
      } else {
        TextFileView(name: opened.file.name, url: opened.url)
      }
    }
  }
}

private struct TextFileView: View {
  let name: String
  let url: URL
  @State private var text: String?
  @State private var read = false

  var body: some View {
    Group {
      if let text {
        ScrollView([.vertical, .horizontal]) {
          ShikiCodeText(text: text, path: name, fontSize: 14)
            .textSelection(.enabled)
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollEdgeFades([.vertical, .horizontal])
      } else if read {
        QuickLookFile(url: url)
      } else {
        Color.clear
      }
    }
    .task(id: url) {
      text = await Self.text(url)
      read = true
    }
  }

  private nonisolated static func text(_ url: URL) async -> String? {
    await Task.detached {
      guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 1_000_000,
        let data = try? Data(contentsOf: url), !data.contains(0)
      else { return nil }

      return String(data: data, encoding: .utf8)
    }.value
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

      #if !os(macOS)
        VStack(spacing: 4) {
          Text(file.name).font(ChatFont.title3.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(2)
          Text(file.size).font(ChatFont.subheadline).foregroundStyle(Palette.muted)
        }
        .multilineTextAlignment(.center)
      #endif

      VStack(spacing: 6) {
        let position = Binding(get: { playback.position }, set: { playback.seek($0) })
        let range = 0...max(playback.duration, 0.1)

        #if os(macOS)
          BoardSlider(value: position, range: range, width: nil).accessibilityLabel("Position")
        #else
          Slider(value: position, in: range).tint(Palette.accent)
        #endif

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
          .hint("Back 15 seconds")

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
        .hint(playback.isPlaying ? "Pause \(file.name)" : "Play \(file.name)")

        Button("Ahead 15 seconds", systemImage: "goforward.15") { playback.seek(playback.position + 15) }
          .font(.system(size: 26))
          .foregroundStyle(Palette.text)
          .hint("Ahead 15 seconds")
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.plain)

      if let failure { Text(failure).font(ChatFont.footnote).foregroundStyle(Palette.red) }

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
