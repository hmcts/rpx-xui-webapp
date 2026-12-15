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
