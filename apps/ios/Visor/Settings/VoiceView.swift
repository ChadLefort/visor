import SwiftUI
import VisorKit

struct VoiceView: View {
  @Environment(AppModel.self) private var app
  @State private var voices = Resource<[SpeechVoice]>()
  @State private var chosen: String?
  @State private var dictation = Dictation()
  @State private var sampleText = ""

  private var speech: WhisperStore { WhisperStore.shared }

  var body: some View {
    List {
      Section {
        testBar
      }
      .listRowBackground(Palette.panel)

      Section {
        ForEach(DictationEngine.allCases) { engine in
          Button {
            speech.engine = engine
          } label: {
            HStack(spacing: 12) {
              Image(systemName: engine == .apple ? "cpu" : "waveform")
                .font(.body)
                .foregroundStyle(Palette.muted)
                .frame(width: 24)

              VStack(alignment: .leading, spacing: 2) {
                Text(engine.title).foregroundStyle(Palette.text)
                Text(engine.subtitle).font(.footnote).foregroundStyle(Palette.muted)
              }

              Spacer()

              if speech.engine == engine {
                Image(systemName: "checkmark").foregroundStyle(Palette.accent)
              }
            }
          }
        }
      } header: {
        Text("Speech engine")
      } footer: {
        if speech.engine == .whisper {
          Text(
            "Whisper runs locally on your iPhone for dictation, Ask Visor, and Talk to Visor. Download a model below to start."
          )
        }
      }
      .listRowBackground(Palette.panel)

      if let error = speech.error {
        Section {
          Label(error, systemImage: "exclamationmark.triangle")
            .font(.footnote)
            .foregroundStyle(Palette.yellow)
        }
        .listRowBackground(Palette.panel)
      }

      if speech.engine == .whisper {
        modelSection(
          title: "English only",
          footer: "Optimized for English. Faster and more accurate for English speech.",
          models: WhisperModel.models(in: .englishOnly))

        modelSection(
          title: "Multilingual",
          footer: "Supports 99 languages including English. Use for non-English or mixed-language speech.",
          models: WhisperModel.models(in: .multilingual))
      }

      Section("Spoken replies") {
        if voices.loading { GhostRows(label: "Loading voices", count: 3) }

        if let problem = voices.problem, voices.value == nil {
          Text(problem).font(.footnote).foregroundStyle(Palette.muted)
        }

        ForEach(voices.value ?? []) { voice in
          Button {
            chosen = voice.id
            app.perform("Couldn't change the voice") { try await $0.chooseVoice(voice.id) }
          } label: {
            HStack {
              VStack(alignment: .leading, spacing: 2) {
                Text(voice.name).foregroundStyle(Palette.text)
                Text(voice.description).font(.footnote).foregroundStyle(Palette.muted)
              }
              Spacer()
              if voice.id == (chosen ?? app.dashboard?.speech?.voice) {
                Image(systemName: "checkmark").foregroundStyle(Palette.accent)
              }
            }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .navigationTitle("Voice")
    .animation(.snappy, value: speech.engine)
    .animation(.snappy, value: dictation.phase)
    .dictationFailureAlert(dictation)
    .onAppear { speech.refreshInstalled() }
    .onDisappear { dictation.cancel() }
    .task { await voices.load(app.client) { try await $0.voices() } }
  }

  @ViewBuilder
  private var testBar: some View {
    if dictation.active {
      DictationBar(dictation: dictation)
    } else {
      HStack(spacing: 10) {
        Text(sampleText.isEmpty ? "Tap to record a test transcription" : sampleText)
          .font(.subheadline)
          .foregroundStyle(sampleText.isEmpty ? Palette.dim : Palette.text)
          .frame(maxWidth: .infinity, alignment: .leading)

        Button("Record test transcription", systemImage: "mic.fill") {
          sampleText = ""
          dictation.start { heard in sampleText = heard }
        }
        .labelStyle(.iconOnly)
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(Palette.onAccent)
        .frame(width: 38, height: 38)
        .background(Palette.red, in: .circle)
        .buttonStyle(.plain)
      }
      .padding(.vertical, 2)
    }
  }

  private func modelSection(title: String, footer: String, models: [WhisperModel]) -> some View {
    Section {
      ForEach(models) { model in
        WhisperModelRow(model: model, store: speech)
      }
    } header: {
      Text(title)
    } footer: {
      Text(footer)
    }
    .listRowBackground(Palette.panel)
  }
}

private struct WhisperModelRow: View {
  let model: WhisperModel
  let store: WhisperStore

  var body: some View {
    let installed = store.installed.contains(model.id)
    let downloading = store.progress[model.id]
    let selected = installed && store.activeModel?.id == model.id

    HStack(spacing: 12) {
      Image(systemName: "puzzlepiece.extension")
        .font(.body)
        .foregroundStyle(Palette.muted)
        .frame(width: 24)

      VStack(alignment: .leading, spacing: 2) {
        Text(model.name).foregroundStyle(Palette.text)
        Text(model.subtitle).font(.footnote).foregroundStyle(Palette.muted)

        if let downloading {
          ProgressView(value: downloading)
            .tint(Palette.accent)
            .padding(.top, 4)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .contentShape(.rect)
      .onTapGesture {
        if installed { store.select(model) } else if downloading == nil { store.download(model) }
      }

      if let downloading {
        Text("\(Int((downloading * 100).rounded()))%")
          .font(.caption.monospacedDigit())
          .foregroundStyle(Palette.muted)

        Button("Cancel download", systemImage: "xmark.circle.fill") { store.cancelDownload(model) }
          .labelStyle(.iconOnly)
          .foregroundStyle(Palette.muted)
          .buttonStyle(.plain)
      } else if installed {
        if selected {
          Image(systemName: "checkmark").foregroundStyle(Palette.accent)
        }

        Button("Delete \(model.name)", systemImage: "trash") { store.delete(model) }
          .labelStyle(.iconOnly)
          .foregroundStyle(Palette.red)
          .buttonStyle(.plain)
          .padding(.leading, 4)
      } else {
        Button("Download \(model.name)", systemImage: "arrow.down.to.line") { store.download(model) }
          .labelStyle(.iconOnly)
          .foregroundStyle(Palette.muted)
          .buttonStyle(.plain)
      }
    }
  }
}
