// Run: groovy scripts/preview-playwright-modes.test.groovy
def loader = new GroovyClassLoader()
def interrupted = loader.parseClass('package org.jenkinsci.plugins.workflow.steps; class FlowInterruptedException extends Exception {}')
def aborted = loader.parseClass(
    'package hudson; class AbortException extends Exception { AbortException(String message) { super(message) } }'
)

def source = new File('Jenkinsfile_CNP').text
for (parameter in ['RUN_PLAYWRIGHT_ACCESSIBILITY_ONLY', 'INCLUDE_PLAYWRIGHT_ACCESSIBILITY']) {
    assert (source =~ /booleanParam\(\s*name: '${parameter}',\s*defaultValue: false/).find()
}
assert !source.contains('PREVIEW_PLAYWRIGHT_MODE')
assert !(source =~ /booleanParam\(\s*name: 'RUN_PLAYWRIGHT_ACCESSIBILITY',/).find()
def previewApiSuite = source.substring(source.indexOf('def createPreviewApiSuite('), source.indexOf("\ndef ", source.indexOf('def createPreviewApiSuite(') + 1))
assert previewApiSuite.contains("recordPlaywrightLoadEvent(previewLoadProfileEvents, 'API', 'start')")
assert previewApiSuite.contains("recordPlaywrightLoadEvent(previewLoadProfileEvents, 'API', 'finish')")
assert !previewApiSuite.contains("playwrightLoadProfileEventsFile('preview')")
def previewApiEvents = []
def previewApiCommands = []
def previewApiJUnitReports = []
def junitPublisher = source.substring(source.indexOf('def publishPlaywrightJUnit ='), source.indexOf('def publishPlaywrightLoadProfile ='))
def previewApiBinding = new Binding([
    params: [API_PW_INCLUDE_TAGS: '', API_PW_EXCLUDED_TAGS_OVERRIDE: '', PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES: false],
    stage: { name, body -> body() },
    withEnv: { values, body ->
        def previous = previewApiCommands.size()
        body()
        if (values.contains('TEST_ENV=demo') && previewApiCommands.size() > previous) previewApiCommands << 'target applied'
    },
    runPreviewPostcodeLookup: { builder, events -> previewApiCommands << 'postcode' },
    recordPlaywrightLoadEvent: { file, label, event -> previewApiEvents << [file, label, event] },
    ensureHtmlReportForPublishing: { dir, file, name, outcome -> assert outcome == 'completed' },
    publishHTML: { values -> },
    fileExists: { file -> file == 'functional-output/tests/playwright-api/odhin-report/playwright-junit.xml' },
    junit: { options -> previewApiJUnitReports << options },
    echo: { message -> }
])
def previewApiScript = new GroovyShell(loader, previewApiBinding).parse(previewApiSuite + '\n' + junitPublisher + '\nreturn publishPlaywrightJUnit')
def previewApiPublisher = previewApiScript.run()
previewApiScript.invokeMethod('createPreviewApiSuite', [
    false,
    false,
    null,
    [yarn: { command -> previewApiCommands << command }],
    ['TEST_ENV=demo'],
    'preview-events.jsonl',
    previewApiPublisher
] as Object[]).call()
assert previewApiEvents == [
    ['preview-events.jsonl', 'API', 'start'],
    ['preview-events.jsonl', 'API', 'finish']
]
assert previewApiCommands == ['test:api:pw:raw', 'target applied']
previewApiCommands.clear()
previewApiScript.createPreviewApiSuite(true, true, null, [:], ['TEST_ENV=demo'], 'events', previewApiPublisher).call()
assert previewApiCommands == ['postcode', 'target applied']
assert previewApiJUnitReports == [[
    allowEmptyResults: false,
    testResults: 'functional-output/tests/playwright-api/odhin-report/playwright-junit.xml'
]]
def start = source.indexOf('    def accessibilityOnly =')
assert start >= 0 : 'Preview needs a smoke skip hook before the library invokes the runner'
def runSuites = source.substring(source.indexOf('def runPreviewPlaywrightSuites('), source.indexOf('withPipeline(type, product, component)'))
def callbacks = source.substring(start, source.indexOf("    afterAlways('smoketest:aat')", start))

def validate = { accessibilityOnly, includeAccessibility, standardFailure, expected, legacyAccessibilityOnly = null, hearingPool = false, executeE2E = false, target = 'aat' ->
    def calls = []
    def env = [TEST_URL: 'https://preview.aat.platform.hmcts.net']
    def context = new Binding([
        configuredPlaywrightEnvironment: target,
        hearingsPoolOnly: hearingPool,
        resolvePreviewApiLanes: { 'api' },
        isPreviewPostcodeInterruption: { error -> false },
        playwrightTargetOverrides: ['TEST_ENV=demo', 'TEST_URL=https://manage-case.demo.platform.hmcts.net'],
        playwrightE2eCommand: 'playwright test --config=playwright.hearings-pool.config.ts',
        params: [
            RUN_PLAYWRIGHT_ACCESSIBILITY_ONLY: accessibilityOnly,
            INCLUDE_PLAYWRIGHT_ACCESSIBILITY: includeAccessibility,
            RUN_PLAYWRIGHT_ACCESSIBILITY: legacyAccessibilityOnly
        ],
        env: env,
        before: { name, body -> body() },
        afterAlways: { name, body ->
            assert env.PW_PREVIEW_SMOKE_DEMO == (target == 'demo').toString()
            if (env.PW_SKIP_PREVIEW_SMOKE != 'true') calls << 'smoke'
            body()
        },
        stage: { name, body ->
            body()
        },
        parallel: { suites ->
            assert suites.failFast == false
            calls.addAll(suites.keySet().findAll { it != 'failFast' })
            if (executeE2E) suites.playwrightE2E()
            if (standardFailure) throw standardFailure
        },
        withEnv: { vars, body ->
            def previous = new LinkedHashMap(env)
            vars.each { item -> def parts = item.split('=', 2); env[parts[0]] = parts.length > 1 ? parts[1] : '' }
            try { body() } finally { env.clear(); env.putAll(previous) }
        },
        load: { name -> [prepare: { true }, publish: { channel, phase, reports -> }] },
        resolveIntegrationRunConfigs: { phase ->
            assert !expected.equals(['accessibility']) && !hearingPool
            [[reportDir: 'integration-reports']]
        },
        channel: '#test',
        ciLoadProfileEventsFile: 'events',
        playwrightAccessibilityReportDir: 'accessibility-reports',
        playwrightAccessibilityReportFile: 'index.html',
        yarnBuilder: [yarn: { command ->
            if (executeE2E) {
                assert command == 'playwright test --config=playwright.hearings-pool.config.ts'
                assert env.TEST_ENV == 'demo'
                assert env.TEST_URL == 'https://manage-case.demo.platform.hmcts.net'
            } else {
                assert command == 'test:accessibility:playwright'
                calls << 'accessibility'
            }
        }],
        ensureHtmlReportForPublishing: { dir, file, name, outcome -> },
        publishPlaywrightJUnit: { file, outcome -> assert outcome == 'completed' },
        assertHtmlReportExists: { dir, file -> },
        publishPlaywrightAccessibilityReport: { label -> },
        recordPlaywrightLoadEvent: { file, label, state -> },
        publishHTML: { args -> },
        archivePlaywrightDiagnostics: { },
        writeBuildSummary: { phase, reports -> },
        publishCiLoadProfile: { label -> },
        echo: { message -> }
    ])
    Exception caught = null
    try {
        new GroovyShell(loader, context).evaluate('''
            def publishPlaywrightAccessibilityJUnit = { }
            def playwrightLoadProfileEventsFile = { phase -> 'events' }
            def publishPlaywrightJUnit = { file, outcome -> }
            def createPreviewApiSuite = { postcodeOnly, runPostcode, selectionFailure, yarnBuilder, overrides, events, junitPublisher -> { } }
        ''' + runSuites + '\n' + callbacks)
    } catch (Exception error) {
        caught = error
    }
    assert standardFailure ? caught.is(standardFailure) : caught == null
    assert env.PW_PREVIEW_SMOKE_DEMO == 'false'
    assert calls == expected
}

def standard = ['smoke', 'api', 'playwrightIntegration', 'playwrightE2E']
validate(null, null, null, standard)
validate(false, false, null, standard, null, false, false, 'demo')
validate(false, false, null, standard)
validate(true, false, null, ['accessibility'])
validate(false, true, null, standard + 'accessibility')
validate(true, true, null, ['accessibility'])
validate(null, null, null, ['accessibility'], true)
def failure = new RuntimeException('standard suite failed')
validate(false, false, failure, standard)
validate(false, true, failure, standard + 'accessibility')
validate(false, true, interrupted.getDeclaredConstructor().newInstance(), standard)
validate(false, true, aborted.getDeclaredConstructor(String).newInstance('script returned exit code 143'), standard)
validate(false, false, null, ['playwrightE2E'], null, true, true)
println 'Preview checkbox matrix passed'

def guardStart = source.indexOf('case "$TEST_ENV:$TEST_URL"')
assert guardStart >= 0
def guard = source.substring(guardStart, source.indexOf('esac', guardStart) + 4)
def previewUrl = 'https://xui-webapp-pr-1.preview.platform.hmcts.net/'
def demoUrl = 'https://manage-case.demo.platform.hmcts.net'
for (target in ['aat', 'demo']) {
    for (url in [previewUrl, demoUrl, demoUrl + '.invalid', '']) {
        def process = new ProcessBuilder('sh', '-c', guard)
        process.environment().putAll([TEST_ENV: target, TEST_URL: url])
        assert (process.start().waitFor() == 0) == (url == (target == 'demo' ? demoUrl : previewUrl))
    }
}
