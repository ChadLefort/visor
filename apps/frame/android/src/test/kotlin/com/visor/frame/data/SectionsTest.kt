package com.visor.frame.data

import java.util.TimeZone
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SectionsTest {
  private fun parse(section: Section, json: String) = Sections.parse(section, json)

  private fun fixture(name: String) =
    javaClass.getResource("/sections/$name.json")?.readText() ?: error("No fixture section $name; run tools/sections.ts")

  private fun count(name: String, vararg path: String): Int {
    var o = JSONObject(fixture(name))
    for (key in path.dropLast(1)) o = o.getJSONObject(key)
    return o.getJSONArray(path.last()).length()
  }

  @Test
  fun readsEverySectionTheWebFramesFixturesSend() {
    for (section in Section.entries.filter { it != Section.CAMERAS }) {
      assertNotNull(section.wire, parse(section, fixture(section.wire)))
    }
    val today = parse(Section.TODAY, fixture("today")) as Today
    assertEquals(count("today", "events"), today.events.size)
    assertEquals(count("today", "todos"), today.todos.size)
    assertEquals(count("today", "needs"), today.needs.size)
    assertEquals(count("today", "working"), today.working.size)
    val home = parse(Section.HOME, fixture("home")) as Home
    assertEquals(count("home", "entities"), home.entities.size)
    assertEquals(count("home", "areas"), home.areas.size)
    val weather = parse(Section.WEATHER, fixture("weather")) as Forecast
    assertEquals(count("weather", "hourly"), weather.hourly.size)
    assertEquals(count("weather", "daily"), weather.daily.size)
    val photos = parse(Section.PHOTOS, fixture("photos")) as Photos
    assertEquals(count("photos", "photos"), photos.ids.size)
    val layout = parse(Section.LAYOUT, fixture("layout")) as Layout
    assertEquals(count("layout", "tabs"), layout.tabs.size)
    @Suppress("UNCHECKED_CAST")
    val history = parse(Section.HISTORY, fixture("history")) as Map<String, Series>
    assertEquals(JSONObject(fixture("history")).length(), history.size)
    val servers = parse(Section.SERVERS, fixture("servers")) as Servers
    assertEquals(count("servers", "systems"), servers.systems.size)
    assertEquals(listOf(ThermalZone("cpu_thermal", 48.2, null), ThermalZone("rp1_adc", 42.1, null)), servers.systems.first { it.id == "wheatley" }.thermalZones)
    val chat = Sections.chat(fixture("chat"))
    assertEquals(count("chat", "messages"), chat?.messages?.size)
  }

  @Test
  fun readsTodayAndIgnoresFieldsItDoesNotKnow() {
    val today = parse(
      Section.TODAY,
      """{"weather":{"temperature":48,"unit":"°F","condition":"partlycloudy","high":54,"low":39,"newField":1},
        "events":[{"id":"standup","title":"Standup","start":"2026-11-12T14:30:00.000Z","end":"2026-11-12T15:00:00Z","allDay":false},
                  {"id":"bad","title":"Bad","start":"not a date","allDay":false}],
        "tomorrow":{"id":"t","title":"Dentist","start":"2026-11-13T17:00:00Z","allDay":false},
        "todos":[{"id":"a","title":"Filter","due":"2026-11-12","overdue":false,"done":false}],
        "needs":[{"id":"n","kind":"approval","title":"Fix it","ref":"TEST-1","actions":[{"id":"approve","label":"Start","primary":true},{"id":"snooze","label":"Snooze"}]}],
        "needsCount":3,"working":[{"id":"w","title":"Implement","running":true,"next":"2026-11-13T00:00:00Z"}],"future":{"x":1}}""",
    ) as Today
    assertEquals(48.0, today.weather?.temperature)
    assertEquals(listOf("standup"), today.events.map { it.id })
    assertEquals(1_794_493_800_000L, today.events[0].start)
    assertEquals("Dentist", today.tomorrow?.title)
    assertEquals(3, today.needsCount)
    assertEquals(listOf(true, false), today.needs[0].actions.map { it.primary })
    assertEquals(true, today.working[0].running)
  }

  @Test
  fun readsTheDetailsTodayAndTheWeatherCarry() {
    val today = parse(
      Section.TODAY,
      """{"events":[{"id":"e","title":"Dentist","start":"2026-11-12T14:30:00Z","allDay":false,"calendar":"Family","location":"12 Main St","notes":"Bring the card."}],
        "todos":[{"id":"a","title":"Filter","overdue":false,"done":false,"notes":"The big one.","repeats":true},{"id":"b","title":"Ink","overdue":false,"done":false}],
        "needs":[],"needsCount":0,"working":[{"id":"agent:chat-1","title":"Porch","running":true,"chat":"chat-1"},{"id":"agent:T-1","title":"Fix","running":true}]}""",
    ) as Today
    assertEquals(listOf("Family", "12 Main St", "Bring the card."), today.events[0].let { listOf(it.calendar, it.location, it.notes) })
    assertEquals(listOf(true, false), today.todos.map { it.repeats })
    assertEquals("The big one.", today.todos[0].notes)
    assertEquals(listOf("chat-1", null), today.working.map { it.chat })

    val forecast = parse(
      Section.WEATHER,
      """{"now":{"temperature":48,"unit":"°F","condition":"sunny","dewPoint":36,"pressure":30.1,"pressureUnit":"inHg","visibility":10,"visibilityUnit":"mi","cloudCoverage":45},
        "hourly":[{"at":"2026-11-12T14:00:00Z","temperature":48,"condition":"sunny","windSpeed":8}],"daily":[]}""",
    ) as Forecast
    assertEquals(listOf(36.0, 30.1, "inHg", 10.0, "mi", 45.0), forecast.now?.let { listOf(it.dewPoint, it.pressure, it.pressureUnit, it.visibility, it.visibilityUnit, it.cloudCoverage) })
    assertEquals(8.0, forecast.hourly[0].windSpeed)
  }

  @Test
  fun readsAChatAndRefusesOneThatIsNot() {
    val chat = Sections.chat(
      """{"title":"Porch","running":true,"messages":[{"id":"m1","from":"owner","blocks":[]},{"id":"m2","from":"visor","blocks":[{"kind":"rule"}]}]}""",
    )
    assertEquals(listOf(true, false), chat?.messages?.map { it.fromOwner })
    assertEquals("Porch", chat?.title)
    assertNull(Sections.chat("""{"title":"Porch"}"""))
    assertNull(Sections.chat("not json"))
  }

  @Test
  fun readsARepliesBlocksAsTheServerParsedThem() {
    val blocks = Sections.chat(fixture("chat"))?.messages?.get(1)?.blocks.orEmpty()
    val steps = blocks[1] as ReplyBlock.Items
    assertEquals(true to 1, steps.ordered to steps.start)
    assertEquals(
      listOf(ReplyInline.Text("Turn them "), ReplyInline.Styled(ReplyStyle.EM, listOf(ReplyInline.Text("on"))), ReplyInline.Text(" at sunset")),
      (steps.items[0].single() as ReplyBlock.Paragraph).children,
    )
    assertEquals(ReplyBlock.Items(false, 1, listOf(listOf(ReplyBlock.Paragraph(listOf(ReplyInline.Text("only on days someone is home")))))), steps.items[1][1])
    val table = blocks[2] as ReplyBlock.Table
    assertEquals(listOf(ReplyAlign.LEFT, ReplyAlign.CENTER, ReplyAlign.RIGHT), table.head.map { it.align })
    assertEquals(ReplyCell(ReplyAlign.RIGHT, listOf(ReplyInline.Text("80%"))), table.rows[0][2])
    assertEquals("trigger:", (blocks[3] as ReplyBlock.Code).text.lineSequence().first())
    val link = (blocks.last() as ReplyBlock.Paragraph).children[1] as ReplyInline.Link
    assertEquals("https://www.home-assistant.io/docs/automation/", link.href)
    assertNull(Sections.chat("""{"title":"Porch","running":true,"messages":[{"id":"m1","from":"visor","blocks":[{"kind":"video"}]}]}"""))
  }

  @Test
  fun showsTheWordsOfAReplyFromAVisorThatSendsNoBlocks() {
    val chat = Sections.chat("""{"title":"Porch","running":false,"messages":[{"id":"m1","from":"visor","text":"It is\n**on**"}]}""")
    assertEquals(
      listOf(ReplyBlock.Paragraph(listOf(ReplyInline.Text("It is"), ReplyInline.Break, ReplyInline.Text("**on**")))),
      chat?.messages?.single()?.blocks,
    )
  }

  @Test
  fun readsALinkedInstancesReportWithItsBadge() {
    val report = Sections.chat(fixture("chat"))?.messages?.last()
    assertEquals(LinkedInstance("GLaDOS", 0xff4ec9b0.toInt(), 0xff1b1f24.toInt(), "server"), report?.instance)
    assertEquals(false, report?.fromOwner)
    val chat = Sections.chat(
      """{"title":"Porch","running":false,"messages":[
        {"id":"r1","from":"visor","blocks":[],"instance":{"name":"Wheatley","color":"#c586c0","ink":"#1b1f24","icon":"core"}},
        {"id":"r2","from":"visor","blocks":[],"instance":{"name":"Wheatley","color":"purple","ink":"#1b1f24"}}]}""",
    )
    assertEquals(listOf("Wheatley" to null, null), chat?.messages?.map { it.instance?.let { badge -> badge.name to badge.icon } })
  }

  @Test
  fun readsTheBadgeOfTheLinkedInstanceARowOrAChatIsOn() {
    val mac = LinkedInstance("Mac M3", 0xff569cd6.toInt(), 0xff1b1f24.toInt(), "laptop")
    val badge = """{"name":"Mac M3","color":"#569cd6","ink":"#1b1f24","icon":"laptop"}"""
    val today = parse(Section.TODAY, fixture("today")) as Today
    assertEquals(listOf(null, null, mac, null), today.working.map { it.instance })
    val waiting = parse(
      Section.TODAY,
      """{"events":[],"todos":[],"needsCount":1,"working":[],
        "needs":[{"id":"n","kind":"question","title":"Pick a paint","detail":"Mac M3 · Green or blue?","actions":[],"instance":$badge}]}""",
    ) as Today
    assertEquals(mac, waiting.needs[0].instance)
    val chat = Sections.chat("""{"title":"Sync","running":true,"on":"Mac M3","instance":$badge,"messages":[]}""")
    assertEquals("Mac M3" to mac, chat?.on to chat?.instance)
  }

  @Test
  fun dropsASectionMissingARequiredField() {
    assertNull(parse(Section.TODAY, """{"events":[],"todos":[],"needs":[],"working":[]}"""))
    assertNull(parse(Section.HOME, """{"connected":"yes","areas":[],"entities":[]}"""))
    assertNull(parse(Section.VOICE, """{"phase":"singing","at":"x"}"""))
    assertNull(parse(Section.NIGHT, """{"start":"25:00","end":"07:00"}"""))
    assertNull(parse(Section.THEME, """{"id":"x","name":"X","scheme":"sepia","tokens":{}}"""))
    assertNull(parse(Section.PHOTOS, "not json"))
    assertNull(parse(Section.PHOTOS, "[1,2]"))
  }

  @Test
  fun readsHomeAndLeavesOutKindsItDoesNotKnow() {
    val home = parse(
      Section.HOME,
      """{"connected":true,"areas":[{"id":"kitchen","name":"Kitchen"}],"entities":[
        {"id":"light.a","kind":"light","name":"A","area":"kitchen","state":"on","sensitive":false,"brightness":80,"rgb":[255,128,0]},
        {"id":"water_heater.b","kind":"water_heater","name":"B","state":"eco","sensitive":false},
        {"id":"lock.c","kind":"lock","name":"C","state":"locked","sensitive":true}]}""",
    ) as Home
    assertEquals(listOf("light.a", "lock.c"), home.entities.map { it.id })
    assertEquals(listOf(255.0, 128.0, 0.0), home.entities[0].rgb)
    assertEquals(EntityKind.LOCK, home.entities[1].kind)
    assertTrue(home.entities[1].sensitive)
  }

  @Test
  fun readsVoicePhotosNightBrightnessAndTheme() {
    val voice = parse(Section.VOICE, """{"phase":"thinking","satellite":"Kitchen Voice","heard":"Lights","at":"2026-11-12T00:00:00Z"}""") as Voice
    assertEquals(Phase.THINKING, voice.phase)
    val photos = parse(Section.PHOTOS, """{"album":"Family","seconds":8,"photos":[{"id":"one"},{"id":"two"}]}""") as Photos
    assertEquals(listOf("one", "two"), photos.ids)
    val focused = parse(
      Section.PHOTOS,
      """{"seconds":8,"photos":[{"id":"a","focus":[0.25,0.1]},{"id":"b","focus":[1.5,0]},{"id":"c","focus":"middle"},{"id":"d","focus":[0.5]},{"id":"e"}]}""",
    ) as Photos
    assertEquals(listOf("a", "b", "c", "d", "e"), focused.ids)
    assertEquals(mapOf("a" to Focus(0.25f, 0.1f)), focused.focus)
    assertEquals(Night("22:00", "07:00"), parse(Section.NIGHT, """{"start":"22:00","end":"07:00"}"""))
    assertEquals(Brightness.DEFAULT, parse(Section.BRIGHTNESS, fixture("brightness")))
    assertEquals(Brightness(80, 5), parse(Section.BRIGHTNESS, """{"day":80,"night":5}"""))
    assertNull(parse(Section.BRIGHTNESS, """{"day":0,"night":5}"""))
    assertNull(parse(Section.BRIGHTNESS, """{"day":3,"night":5}"""))
    assertNull(parse(Section.BRIGHTNESS, """{"day":80,"night":80}"""))
    assertNull(parse(Section.BRIGHTNESS, """{"day":50,"night":5.5}"""))
    assertNull(parse(Section.BRIGHTNESS, """{"day":50}"""))
    val theme = parse(Section.THEME, """{"id":"github-light","name":"GitHub Light","scheme":"light","tokens":{"bg":"#ffffff","n":1}}""") as Theme
    assertEquals(false, theme.dark)
    assertEquals(mapOf("bg" to "#ffffff"), theme.tokens)
  }

  @Test
  fun readsTheWeatherForecast() {
    val forecast = parse(
      Section.WEATHER,
      """{"now":{"temperature":48,"unit":"°F","condition":"partlycloudy","apparent":44,"humidity":62,"windSpeed":8,"windBearing":315,"windUnit":"mph","uv":2},
        "hourly":[{"at":"2026-11-12T15:00:00Z","temperature":48,"condition":"cloudy","precipitation":10},{"at":"2026-11-12T16:00:00Z","temperature":50,"condition":"rainy"}],
        "daily":[{"date":"2026-11-12","high":54,"low":39,"condition":"partlycloudy","precipitation":60},{"date":"2026-11-13","high":58,"condition":"sunny"}],
        "sunrise":"2026-11-13T11:52:00Z","sunset":"2026-11-12T21:58:00Z"}""",
    ) as Forecast
    assertEquals(315.0, forecast.now?.windBearing)
    assertEquals(listOf(10.0, null), forecast.hourly.map { it.precipitation })
    assertNull(forecast.daily[1].low)
    assertEquals(Instants.parse("2026-11-13T11:52:00Z"), forecast.sunrise)
    assertNull(parse(Section.WEATHER, """{"hourly":[],"daily":[{"date":"2026-11-12","condition":"x"}]}"""))
  }

  @Test
  fun readsInstantsWithAndWithoutZones() {
    val utc = TimeZone.getTimeZone("UTC")
    assertEquals(0L, Instants.parse("1970-01-01T00:00:00Z", utc))
    assertEquals(1_794_493_800_000L, Instants.parse("2026-11-12T14:30:00.000Z", utc))
    assertEquals(1_794_493_800_000L, Instants.parse("2026-11-12T09:30:00-05:00", utc))
    assertEquals(1_794_493_800_123L, Instants.parse("2026-11-12T15:30:00.123456+01:00", utc))
    assertEquals(1_794_493_800_000L, Instants.parse("2026-11-12T09:30", TimeZone.getTimeZone("America/New_York")))
    assertNull(Instants.parse("2026-13-12T09:30:00Z"))
    assertNull(Instants.parse("tomorrow"))
    assertNull(Instants.parse(null))
  }

  @Test
  fun readsAnAreasIconWhenTheFrameHasIt() {
    val home = parse(
      Section.HOME,
      """{"connected":true,"areas":[{"id":"kitchen","name":"Kitchen","icon":"utensils"},{"id":"den","name":"Den","icon":"no-such-icon"},{"id":"hall","name":"Hall"}],"entities":[]}""",
    ) as Home
    assertEquals(listOf("utensils", null, null), home.areas.map { it.icon })
  }

  @Test
  fun readsWhetherACoverCanStop() {
    val home = parse(
      Section.HOME,
      """{"connected":true,"areas":[],"entities":[
        {"id":"cover.garage","kind":"cover","name":"Garage","state":"closed","sensitive":true,"canStop":true},
        {"id":"cover.blinds","kind":"cover","name":"Blinds","state":"open","sensitive":false}]}""",
    ) as Home
    assertEquals(listOf(true, null), home.entities.map { it.canStop })
  }

  @Test
  fun readsTheSmallerKindsSheetsAndDropsKindsItDoesNotKnow() {
    val home = parse(
      Section.HOME,
      """{"connected":true,"areas":[],"entities":[
        {"id":"switch.coffee","kind":"switch","name":"Coffee","state":"on","sensitive":false,"since":"2026-11-12T14:30:00Z","power":{"value":1200,"unit":"W"}},
        {"id":"scene.movie","kind":"scene","name":"Movie","state":"scening","sensitive":false,"members":[{"name":"Lights","state":"on"}]},
        {"id":"alarm_control_panel.home","kind":"alarm","name":"Alarm","state":"disarmed","sensitive":true,"armModes":["home","away"],"code":"number","codeToArm":true},
        {"id":"person.resident","kind":"person","name":"Chell","state":"home","sensitive":false,"battery":76},
        {"id":"valve.garden","kind":"valve","name":"Garden","state":"closed","sensitive":false}]}""",
    ) as Home
    assertEquals(listOf("switch.coffee", "scene.movie", "alarm_control_panel.home", "person.resident"), home.entities.map { it.id })
    val (coffee, movie, alarm, chell) = home.entities
    assertEquals(1_794_493_800_000L, coffee.since)
    assertEquals(Power(1200.0, "W"), coffee.power)
    assertEquals(listOf(SceneMember("Lights", "on")), movie.members)
    assertEquals(listOf(EntityKind.ALARM, EntityKind.PERSON), listOf(alarm.kind, chell.kind))
    assertEquals(listOf("home", "away"), alarm.armModes)
    assertEquals("number", alarm.code)
    assertTrue(alarm.codeToArm)
    assertEquals(76.0, chell.battery)
  }
}
