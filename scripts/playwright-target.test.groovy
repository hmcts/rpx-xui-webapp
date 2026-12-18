// Run: groovy scripts/playwright-target.test.groovy
// Executes the actual target configuration; this is not a Jenkins Script Security sandbox.
import groovy.json.JsonOutput

def results = []
def check = { String name, Closure body ->
    try {
        body()
        results << [name: name, status: 'passed']
    } catch (AssertionError | Exception failure) {
        results << [name: name, status: 'failed', error: failure.message]
    }
}
def sources = ['CNP': new File('Jenkinsfile_CNP').text, 'nightly': new File('Jenkinsfile_nightly').text]
def configure = { String pipeline, String target, boolean shared = true, Map supplied = [:] ->
    def env = [
        TEST_URL: 'https://preview.aat.platform.hmcts.net',
        EXUI_BASE_URL: 'https://inherited.invalid', MANAGE_CASES_BASE_URL: 'https://inherited.invalid/cases'
    ]
    def binding = new Binding([
        env: env, params: [TEST_ENV: target] + supplied, echo: { message -> },
        error: { message -> throw new IllegalArgumentException(message.toString()) }
    ])
    String source = sources[pipeline]
    def overrides
    if (pipeline == 'CNP') {
        String method = source.substring(source.indexOf('def configurePlaywrightEnvironment('), source.indexOf('def secrets = ['))
        overrides = new GroovyShell(binding).parse(method).configurePlaywrightEnvironment(target, shared)
    } else {
        String setup = source.substring(source.indexOf('def configuredPlaywrightEnvironment ='), source.indexOf('def yarnBuilder ='))
        new GroovyShell(binding).evaluate(setup + '\nconfigurePlaywrightEnvironment()')
        overrides = []
    }
    [env: env, overrides: overrides]
}
def rejects = { Closure body ->
    boolean rejected = false
    try { body() } catch (IllegalArgumentException expected) { rejected = true }
    assert rejected: 'Expected the explicit URL contract to reject this input'
}

sources.each { pipeline, source ->
    check("${pipeline}: TEST_ENV is a choice with AAT first") {
        def binding = new Binding([choice: { options -> options + [kind: 'choice'] }, string: { options -> options },
            text: { options -> options }, booleanParam: { options -> options }, parameters: { values -> values }])
        def declaration = source.substring(source.indexOf('parameters(['), source.indexOf('\n])'))
        def options = new GroovyShell(binding).evaluate(declaration).findAll { it.name == 'TEST_ENV' }
        assert options*.kind == ['choice']
        assert options*.choices == [['aat', 'demo']]
    }
    for (String selected in [null, 'aat', 'demo', 'production']) {
        check("${pipeline}: ${selected ?: 'default'} validates before binding the selected vault") {
            def loaded = []
            def env = [BRANCH_NAME: 'PR-123', PRL_HEARINGS_S2S_URL: 'https://inherited.invalid']
            def shell = new GroovyShell(new Binding([
                params: [TEST_ENV: selected], env: env, echo: { message -> },
                loadVaultSecrets: { values -> loaded << values },
                error: { message -> throw new IllegalArgumentException(message.toString()) }
            ]))
            def setup = source.substring(source.indexOf('def configuredPlaywrightEnvironment ='),
                source.indexOf(pipeline == 'CNP' ? 'def secrets = [' : 'def yarnBuilder ='))
            def vault = source.substring(source.indexOf('def secrets = ['), source.indexOf('\n}', source.indexOf('static LinkedHashMap<String, Object> secret(')) + 2)
            def wiring = source.substring(source.indexOf('enableSlackNotifications(channel)') + 'enableSlackNotifications(channel)'.length(),
                source.indexOf('env.PW_CIVIL_CASE_FLAGS_COURT_STAFF_ALIAS'))
            def run = { shell.evaluate([setup, vault, wiring].join('\n')) }
            if (selected == 'production') {
                rejects(run)
                assert loaded.empty
            } else {
                run()
                def target = selected ?: 'aat'
                assert env.TEST_ENV == target
                assert loaded.size() == 1
                assert loaded[0].keySet()*.toString() == ["rpx-${target}".toString()]
                def variables = loaded[0].values().first()*.envVariable
                assert variables.containsAll(['IDAM_SECRET', 'S2S_SECRET', 'TEST_PASSWORD'])
                assert !variables.contains('PRL_HEARINGS_S2S_URL')
                assert env.S2S_URL == "http://rpe-service-auth-provider-${target}.service.core-compute-${target}.internal/testing-support/lease"
                assert env.PRL_HEARINGS_S2S_URL == env.S2S_URL
                if (pipeline == 'nightly') {
                    assert env.TEST_TYPE == target.toUpperCase()
                    assert env.CITIZEN_FRONTEND_BASE_URL == "https://privatelaw.${target}.platform.hmcts.net/"
                }
            }
        }
    }
    check("${pipeline}: constructor-free S2S contract") {
        assert !(source =~ /\bnew\s+(?:java\.net\.)?URI\s*\(/).find(): 'URI construction must not require a controller signature approval'
    }
    for (String target in ['aat', 'demo']) {
        String endpoint = "rpe-service-auth-provider-${target}.service.core-compute-${target}.internal/testing-support/lease"
        def valid = [default: null, blank: '', http: "http://${endpoint}", https: "https://${endpoint}", trailing: " https://${endpoint}/// "]
        valid.each { label, value ->
            check("${pipeline} ${target}: ${label} S2S") {
                def actual = configure(pipeline, target, true, value == null ? [:] : [S2S_URL: value])
                String expected = value?.trim() ?: "http://${endpoint}"
                assert actual.env.S2S_URL == expected
                assert actual.env.TEST_ENV == target
                if (pipeline == 'CNP') {
                    assert actual.env.TEST_URL == 'https://preview.aat.platform.hmcts.net'
                    assert actual.overrides.contains("TEST_URL=https://manage-case.${target}.platform.hmcts.net".toString())
                    assert actual.overrides.contains("EXUI_BASE_URL=https://manage-case.${target}.platform.hmcts.net".toString())
                    assert actual.overrides.contains("MANAGE_CASES_BASE_URL=https://manage-case.${target}.platform.hmcts.net/cases".toString())
                } else assert actual.env.TEST_URL == "https://manage-case.${target}.platform.hmcts.net"
            }
        }
        String other = target == 'aat' ? 'demo' : 'aat'
        def invalid = [
            scheme: "ftp://${endpoint}", host: 'https://attacker.invalid/testing-support/lease',
            hostSuffix: "http://rpe-service-auth-provider-${target}.service.core-compute-${target}.internal.attacker.invalid/testing-support/lease",
            crossEnvironment: "http://rpe-service-auth-provider-${other}.service.core-compute-${other}.internal/testing-support/lease",
            path: "http://${endpoint}/extra", query: "http://${endpoint}?test=synthetic", fragment: "http://${endpoint}#synthetic",
            userinfo: "http://synthetic@${endpoint}", port: "http://rpe-service-auth-provider-${target}.service.core-compute-${target}.internal:8080/testing-support/lease",
            encodedPath: "http://rpe-service-auth-provider-${target}.service.core-compute-${target}.internal/testing-support/%6cease",
            malformed: 'not a URL'
        ]
        invalid.each { label, value ->
            check("${pipeline} ${target}: rejects ${label}") {
                rejects { configure(pipeline, target, true, [S2S_URL: value]) }
            }
        }
        check("${pipeline} ${target}: rejects cross-environment TEST_URL") {
            rejects { configure(pipeline, target, true, [TEST_URL: "https://manage-case.${other}.platform.hmcts.net"]) }
        }
        check("${pipeline} ${target}: normalizes selected TEST_URL") {
            def actual = configure(pipeline, target, true, [TEST_URL: " https://manage-case.${target}.platform.hmcts.net/// "])
            if (pipeline == 'nightly') assert actual.env.TEST_URL == "https://manage-case.${target}.platform.hmcts.net"
            else assert actual.overrides.contains("TEST_URL=https://manage-case.${target}.platform.hmcts.net".toString())
        }
    }
    check("${pipeline}: rejects unsupported environment") { rejects { configure(pipeline, 'production') } }
}
check('CNP: ordinary AAT preview remains unchanged') {
    def actual = configure('CNP', 'aat', false)
    assert actual.overrides == []
    assert actual.env.TEST_URL == 'https://preview.aat.platform.hmcts.net'
    assert actual.env.EXUI_BASE_URL == 'https://inherited.invalid'
    assert actual.env.MANAGE_CASES_BASE_URL == 'https://inherited.invalid/cases'
}
for (String target in ['aat', 'demo']) {
    check("nightly ${target}: aligns inherited Lighthouse base URLs") {
        def actual = configure('nightly', target)
        assert actual.env.EXUI_BASE_URL == actual.env.TEST_URL
        assert actual.env.MANAGE_CASES_BASE_URL == actual.env.TEST_URL + '/cases'
    }
}
println JsonOutput.toJson([suite: 'pipeline-target', selected: results.size(), passed: results.count { it.status == 'passed' }, failed: results.count { it.status == 'failed' }, tests: results])
if (results.any { it.status == 'failed' }) System.exit(1)
