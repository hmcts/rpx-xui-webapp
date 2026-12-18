// Run: groovy scripts/playwright-accessibility-target.test.groovy
// Run actual CNP callbacks with fake pipeline steps; never launches browsers or services.
import groovy.json.JsonOutput

def source = new File('Jenkinsfile_CNP').text
def method = source.substring(source.indexOf('def configurePlaywrightEnvironment('), source.indexOf('def secrets = ['))
def runSuites = source.substring(source.indexOf('def runPreviewPlaywrightSuites('), source.indexOf('withPipeline(type, product, component)'))
def callbacks = source.substring(source.indexOf('    def accessibilityOnly ='), source.lastIndexOf('\n}'))
def loader = new GroovyClassLoader()
loader.parseClass('package org.jenkinsci.plugins.workflow.steps; class FlowInterruptedException extends Exception {}')
loader.parseClass('package hudson; class AbortException extends Exception {}')
def results = []

def check = { String name, String phase, String target, boolean shared, boolean only ->
    try {
        String inherited = phase == 'preview' ? 'https://preview.aat.platform.hmcts.net' : 'https://manage-case.aat.platform.hmcts.net'
        def env = [PW_PREVIEW_SMOKE_DEMO: 'false', PW_SKIP_PREVIEW_SMOKE: 'false', TEST_ENV: 'aat', TEST_TYPE: phase.toUpperCase(), TEST_URL: inherited,
            EXUI_BASE_URL: inherited, MANAGE_CASES_BASE_URL: inherited + '/cases']
        def params = [TEST_ENV: target, RUN_PLAYWRIGHT_ACCESSIBILITY_ONLY: only,
            INCLUDE_PLAYWRIGHT_ACCESSIBILITY: !only]
        def targetBinding = new Binding([env: env, params: params, echo: { message -> },
            error: { message -> throw new IllegalArgumentException(message.toString()) }])
        def overrides = new GroovyShell(targetBinding).parse(method).configurePlaywrightEnvironment(target, shared)
        def before = new LinkedHashMap(env)
        def commands = []
        def context = new Binding([
            env: env, params: params, configuredPlaywrightEnvironment: target, hearingsPoolOnly: false, playwrightTargetOverrides: overrides,
            resolvePreviewApiLanes: { 'api' },
            isPreviewPostcodeInterruption: { error -> false },
            before: { event, body -> if (event == "smoketest:${phase}") body() },
            afterAlways: { event, body -> if (event == "smoketest:${phase}") body() },
            stage: { label, body -> body() },
            parallel: { suites ->
                assert suites.failFast == false
                if (phase == 'aat') {
                    assert suites.keySet() == ['failFast', 'playwrightAccessibility'] as Set
                    suites.playwrightAccessibility()
                }
            },
            withEnv: { settings, body ->
                def previous = new LinkedHashMap(env)
                settings.each { item -> def pair = item.split('=', 2); env[pair[0]] = pair.length > 1 ? pair[1] : '' }
                try { body() } finally { env.clear(); env.putAll(previous) }
            },
            yarnBuilder: [yarn: { command -> commands << [command: command, environment: new LinkedHashMap(env)] }],
            load: { path -> [prepare: { files -> true }, publish: { channel, label, reports -> }] },
            resolveIntegrationRunConfigs: { label -> [[reportDir: 'synthetic-integration-report']] },
            channel: '#synthetic', ciLoadProfileEventsFile: 'synthetic-events',
            playwrightAccessibilityReportDir: 'synthetic-reports', playwrightAccessibilityReportFile: 'index.html',
            recordPlaywrightLoadEvent: { Object... values -> }, assertHtmlReportExists: { Object... values -> },
            publishHTML: { config -> }, publishPlaywrightAccessibilityReport: { label -> },
            writeBuildSummary: { Object... values -> }, archivePlaywrightDiagnostics: { }, publishCiLoadProfile: { label -> },
            echo: { message -> }
        ])
        new GroovyShell(loader, context).evaluate('''
            def publishPlaywrightAccessibilityJUnit = { }
            def playwrightLoadProfileEventsFile = { phase -> 'synthetic-events' }
            def publishPlaywrightJUnit = { file, outcome -> }
            def createPreviewApiSuite = { postcodeOnly, runPostcode, selectionFailure, yarnBuilder, overrides, events, junitPublisher -> { } }
        ''' + runSuites + '\n' + callbacks)
        assert commands.size() == 1
        assert commands[0].command == 'test:accessibility:playwright'
        def observed = commands[0].environment
        String expected = shared ? "https://manage-case.${target}.platform.hmcts.net" : inherited
        assert observed.TEST_ENV == target
        assert observed.TEST_URL == expected
        assert observed.EXUI_BASE_URL == expected
        assert observed.MANAGE_CASES_BASE_URL == expected + '/cases'
        assert observed.S2S_URL == "http://rpe-service-auth-provider-${target}.service.core-compute-${target}.internal/testing-support/lease"
        assert observed.TEST_TYPE == (shared ? target.toUpperCase() : phase.toUpperCase())
        assert env == before: 'Target overrides must not leak outside the command scope'
        results << [name: name, status: 'passed']
    } catch (AssertionError | Exception failure) {
        results << [name: name, status: 'failed', error: failure.message]
    }
}
check('ordinary AAT preview accessibility-only preserves preview', 'preview', 'aat', false, true)
check('ordinary AAT preview included accessibility preserves preview', 'preview', 'aat', false, false)
check('Demo preview accessibility-only receives Demo target', 'preview', 'demo', true, true)
check('Demo preview included accessibility receives Demo target', 'preview', 'demo', true, false)
check('AAT callback receives explicit AAT target', 'aat', 'aat', true, true)
check('AAT callback receives selected Demo target', 'aat', 'demo', true, true)
println JsonOutput.toJson([suite: 'pipeline-accessibility-target', selected: results.size(), passed: results.count { it.status == 'passed' }, failed: results.count { it.status == 'failed' }, tests: results])
if (results.any { it.status == 'failed' }) System.exit(1)
