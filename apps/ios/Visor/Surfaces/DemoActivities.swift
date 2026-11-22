#if DEBUG
  import ActivityKit
  import Foundation
  import VisorKit

  /// The Live Activities screenshot tours show without a run or a mic.
  extension DemoMode {
    /// Stand-in runs for the island tours: `-VisorActivityDemo working`, `chat`, `many`, `crowd`
    /// or `needs`.
    static func runs(_ name: String) -> RunsActivity {
      let now = Date.now.timeIntervalSince1970
      let run = { (key: String, title: String, stage: String, index: Int, status: ActivityStatus, ago: Double) in
        RunsActivity.Run(
          key: key, title: title, stage: stage, stageIndex: index, stageCount: 8, status: status, startedAt: now - ago)
      }
      let login = run("TEST-428", "Fix the login loop", "Implement", 3, .running, 724)
      let board = run("TEST-431", "Chamber board on phones", "Validate", 4, .running, 221)
      let footer = run("TEST-429", "Footer year", "Review", 5, .approval, 1800)
      let notes = RunsActivity.Run(
        key: "chat-7f3a", title: "Turret calibration notes", stage: "Working", stageIndex: 0, stageCount: 1,
        status: .running, startedAt: now - 40, chat: true)

      switch name {
      case "many":
        return RunsActivity(
          runs: [login, board, notes], running: 3, needs: 0, detail: "Implement")
      case "crowd":
        // Five run and the activity has three rows, so the counts say five and the list "and 2 more".
        return RunsActivity(runs: [login, board, notes], running: 5, needs: 0, detail: "Implement")
      case "chat":
        return RunsActivity(runs: [notes], running: 1, needs: 0, detail: "Working")
      case "needs":
        return RunsActivity(
          runs: [login, board, footer], running: 2, needs: 1,
          detail: "Validate passed: 3 checks green, 2 files changed.")
      default:
        return RunsActivity(runs: [login], running: 1, needs: 0, detail: "Running bun test src/login")
      }
    }

    /// Shows `runs(name)` in a Live Activity of its own.
    static func showRuns(_ name: String) {
      Task {
        for activity in Activity<VisorActivityAttributes>.activities {
          await activity.end(nil, dismissalPolicy: .immediate)
        }
        // An Ask Visor demo another tour left would take the island.
        for activity in Activity<VoiceActivityAttributes>.activities {
          await activity.end(nil, dismissalPolicy: .immediate)
        }

        _ = try? Activity.request(
          attributes: VisorActivityAttributes(), content: .init(state: runs(name), staleDate: nil), pushType: nil)
      }
    }

    /// Walks Ask Visor's island through a question without the mic or a server: `-VisorQuickAskDemo YES`.
    static func walkQuickAsk() {
      guard
        let id = try? Activity.request(
          attributes: VoiceActivityAttributes(), content: .init(state: .start, staleDate: nil), pushType: nil
        ).id
      else { return }

      let reach = Int(SentinelEye.reach)

      // Found by its id where it's used, since an activity can't be sent between threads.
      Task.detached {
        let activity = Activity<VoiceActivityAttributes>.activities.first { $0.id == id }
        var state = VoiceActivityAttributes.ContentState.start

        for step in 0..<200 {
          let at = Double(step) * 0.25

          if step == 40 {
            state.phase = .thinking
            state.levels = VoiceLevels.thinking
          } else if step == 52 {
            state.phase = .speaking
            state.reply = "Two things need you: TEST-428 waits on approval, and the dependency review starts at nine."
            state.look = .ahead
          }

          switch state.phase {
          case .listening:
            state.heard = String("What needs me this morning?".prefix(step))
            state.levels = Array(state.levels.dropFirst()) + [Float(0.2 + 0.7 * abs(sin(at * 3)))]
          case .thinking:
            // Side to side about as often as Sentinel scans.
            state.look = .init(x: (step - 40) / 3 % 2 == 0 ? -reach : reach, y: 0)
          case .speaking:
            state.levels = (0..<VoiceLevels.count).map { Float(0.25 + 0.6 * abs(sin(at * 7 + Double($0)))) }
          case .done:
            break
          }

          await activity?.update(.init(state: state, staleDate: nil))
          try? await Task.sleep(for: .milliseconds(250))
        }

        state.phase = .done
        await activity?.end(.init(state: state, staleDate: nil), dismissalPolicy: .after(.now.addingTimeInterval(8)))
      }
    }
  }
#endif
