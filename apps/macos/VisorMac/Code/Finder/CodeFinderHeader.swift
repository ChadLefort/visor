import SwiftUI
import VisorKit

struct CodeFinderHeader: View {
  @Environment(AppModel.self) private var app
  @Binding var picker: CodeFinderState.PickerKind
  @Binding var grep: CodeFinderState.GrepKind
  @Binding var options: CodeGrepOptions
  let directory: CodeDirectory?
  let directories: [CodeDirectory]
  let onDirectory: (CodeDirectory) -> Void
  let onSubmit: () -> Void
  let onStep: (Int) -> Void
  let onClose: () -> Void
  @State private var folderOpen = false
  @State private var folderKeyed: String?

  var body: some View {
    HStack(spacing: Space.sm) {
      segmentedPicker(
        selection: $picker, options: CodeFinderState.PickerKind.allCases, label: \.title, accessibility: "Search by")

      if picker == .grep {
        segmentedPicker(
          selection: $grep, options: CodeFinderState.GrepKind.allCases, label: \.title, accessibility: "Match")

        if grep != .fuzzy {
          toggleChip(
            label: "Aa", help: "Match case (Option+C)", active: options.matchCase
          ) {
            options.matchCase.toggle()
          }

          toggleChip(
            label: "ab", help: "Whole word (Option+W)", active: options.wholeWord, underlined: true
          ) {
            options.wholeWord.toggle()
          }
        }

        pathsField
      }

      Spacer(minLength: Space.xs)

      if let directory, !directories.isEmpty {
        directoryPicker(directory)
      }

      Button("Close", systemImage: "xmark", action: onClose)
        .labelStyle(.iconOnly)
        .buttonStyle(QuietButtonStyle())
        .font(.system(size: 13, weight: .semibold))
        .foregroundStyle(Palette.muted)
        .frame(width: 28, height: 28)
        .help("Close")
    }
    .padding(.horizontal, Space.md)
    .frame(height: 48)
  }

  private func segmentedPicker<Option: Hashable>(
    selection: Binding<Option>, options: [Option], label: @escaping (Option) -> String, accessibility: String
  ) -> some View {
    HStack(spacing: 2) {
      ForEach(options, id: \.self) { option in
        let active = selection.wrappedValue == option

        Button {
          selection.wrappedValue = option
        } label: {
          Text(label(option))
            .font(.desk(.caption, weight: active ? .semibold : .medium))
            .foregroundStyle(active ? Palette.text : Palette.muted)
            .padding(.horizontal, 10)
            .frame(height: 26)
            .background(active ? Palette.text.opacity(0.11) : Color.clear, in: .rect(cornerRadius: 7))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
      }
    }
    .padding(2)
    .background(Palette.text.opacity(0.05), in: .rect(cornerRadius: 9))
    .overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Palette.text.opacity(0.08)) }
    .accessibilityLabel(accessibility)
  }

  private func toggleChip(
    label: String, help: String, active: Bool, underlined: Bool = false, action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      Text(label)
        .font(.mono(.caption, weight: .semibold))
        .underline(underlined)
        .foregroundStyle(active ? Palette.accent : Palette.muted)
        .frame(width: 28, height: 28)
        .background(active ? Palette.accent.opacity(0.16) : Palette.text.opacity(0.05), in: .rect(cornerRadius: 8))
        .overlay {
          RoundedRectangle(cornerRadius: 8)
            .strokeBorder(active ? Palette.accent.opacity(0.45) : Palette.text.opacity(0.08))
        }
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .help(help)
    .accessibilityAddTraits(active ? .isSelected : [])
  }

  private var pathsField: some View {
    HStack(spacing: Space.xs) {
      Image(systemName: "folder.badge.magnifyingglass")
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
        .accessibilityHidden(true)

      TextField("src/**, !*.test.ts", text: $options.paths)
        .textFieldStyle(.plain)
        .font(.mono(.caption))
        .foregroundStyle(Palette.text)
        .autocorrectionDisabled()
        .onSubmit(onSubmit)
        .onKeyPress(.downArrow) {
          onStep(1)
          return .handled
        }
        .onKeyPress(.upArrow) {
          onStep(-1)
          return .handled
        }
        .onKeyPress(.escape) {
          onClose()
          return .handled
        }
        .accessibilityLabel("Only in these paths")
    }
    .padding(.horizontal, Space.sm)
    .frame(width: 210, height: 28)
    .background(Palette.text.opacity(0.05), in: .rect(cornerRadius: 8))
    .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.text.opacity(0.08)) }
  }

  private func directoryPicker(_ current: CodeDirectory) -> some View {
    Button {
      folderOpen.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        directoryMark(current)
        Text(directoryName(current))
          .font(.desk(.caption, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .truncationMode(.middle)
        Image(systemName: "chevron.down")
          .font(.system(size: 9))
          .foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, 10)
      .frame(height: 28)
      .background(Palette.text.opacity(0.06), in: .rect(cornerRadius: 8))
      .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.text.opacity(0.09)) }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .help("Search another project or worktree")
    .anchoredPopover(isPresented: $folderOpen, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("Projects and worktrees")

        ForEach(directories) { item in
          PopoverRow(
            directoryName(item), detail: item.detail, selected: item.path == current.path,
            highlighted: folderKeyed == item.path
          ) {
            pickDirectory(item.path)
          } lead: {
            directoryMark(item)
          }
        }
      }
      .popoverKeys(directories.map(\.path), highlighted: $folderKeyed, choose: pickDirectory)
    }
  }

  private func pickDirectory(_ path: String) {
    folderOpen = false

    if let match = directories.first(where: { $0.path == path }) {
      onDirectory(match)
    }
  }

  @ViewBuilder
  private func directoryMark(_ directory: CodeDirectory) -> some View {
    if let project = app.knownProject(at: directory.projectPath) {
      ProjectIcon(project: project, size: 14)
    } else {
      Image(systemName: "book.closed").font(.system(size: 12)).foregroundStyle(Palette.muted)
    }
  }

  private func directoryName(_ directory: CodeDirectory) -> String {
    directory.mainCheckout == nil ? app.knownProject(at: directory.path)?.name ?? directory.name : directory.name
  }
}
