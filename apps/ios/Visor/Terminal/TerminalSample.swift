#if DEBUG
  import Foundation
  import Synchronization
  import VisorKit

  /// Canned output and a local echo, for screenshots of the drawing without a server.
  nonisolated final class SampleTransport: TerminalTransport {
    private let screen = Mutex<AsyncThrowingStream<TerminalOutput, any Error>.Continuation?>(nil)

    var mirrored: Bool { false }

    func connect(_ size: TerminalSize) async throws -> AsyncThrowingStream<TerminalOutput, any Error> {
      let (output, continuation) = AsyncThrowingStream<TerminalOutput, any Error>.makeStream()

      continuation.yield(.replay(Data(Self.output.utf8)))
      screen.withLock { $0 = continuation }

      return output
    }

    func input(_ text: String) async throws {
      screen.withLock { _ = $0?.yield(.data(Data((text == "\r" ? "\r\n" : text).utf8))) }
    }

    func keys(_ steps: [TerminalChatKeyStep]) async throws {
      for step in steps {
        switch step {
        case .paste(let text): try await input(text)
        case .key(.enter): try await input("\r")
        case .key: break
        }
      }
    }

    func resize(_ size: TerminalSize) async throws {}

    private static let output =
      "\u{1B}[44;30m \u{F07C} ~/visor \u{1B}[45;34m\u{E0B0}\u{1B}[30m \u{E725} ios-app \u{1B}[0;35m\u{E0B0}\u{1B}[0m \u{F00C}\r\n"
      + "\u{1B}[1;32m~/visor\u{1B}[0m on \u{1B}[35mios-terminal\u{1B}[0m\r\n$ ls\r\n"
      + "\u{1B}[1;34mapps\u{1B}[0m  \u{1B}[1;34mdocs\u{1B}[0m  \u{1B}[1;34mpackages\u{1B}[0m  package.json  \u{1B}[33mREADME.md\u{1B}[0m\r\n"
      + "$ git log --oneline -3\r\n"
      + "\u{1B}[33m400f389\u{1B}[0m Plan the iPhone terminal\r\n"
      + "\u{1B}[33m8441c03\u{1B}[0m Copilot usage from an org pool\r\n"
      + "\u{1B}[33m29f0fa0\u{1B}[0m Keep a broken gh apart\r\n"
      + "$ colors\r\n"
      + (1...6).map { "\u{1B}[4\($0)m   \u{1B}[0m" }.joined() + "\r\n"
      + "\u{1B}[1mbold\u{1B}[0m \u{1B}[3mitalic\u{1B}[0m \u{1B}[4munderline\u{1B}[0m \u{1B}[7minverse\u{1B}[0m\r\n$ "
  }
#endif
