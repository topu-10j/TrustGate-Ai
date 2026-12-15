import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPostgresKnowledge} from '../src/postgres-knowledge.js';
import {readSlackMessages} from '../src/slack-reader.js';

test('semantic matches outrank weaker keyword matches without removing access controls', async () => {
    const calls = [];
    const vector = Array(384).fill(0.1);

    const knowledge = await createPostgresKnowledge({
        async query(sql,args) {
            calls.push({sql,args});
            return {rowCount:1,rows:[]};
        }
    },{
        embed:async (mode,texts)=>{
            assert.equal(mode,'query');
            assert.deepEqual(texts,['Do workers get free midday meals?']);
            return [vector];
        }
    });

    await knowledge.search(
        'Do workers get free midday meals?',
        'intern',
        'intern@example.invalid'
    );

    const {sql,args} = calls.at(-1);

    assert.match(sql,/ORDER BY\s+CASE WHEN/);
    assert.match(sql,/>= 0\.78 THEN/);
    assert.match(sql,/rank\.score DESC/);
    assert.match(sql,/scan_status = 'clean'/);
    assert.match(sql,/archived_at IS NULL/);
    assert.match(sql,/access_level = ANY/);
    assert.match(sql,/trustgate_document_scopes/);
    assert.match(sql,/trustgate_account_scopes/);

    assert.deepEqual(args[1],['public']);
    assert.equal(args[2],'intern@example.invalid');
    assert.equal(JSON.parse(args[3]).length,384);
});

test('keyword retrieval remains available without embeddings', async () => {
    const calls=[];

    const knowledge=await createPostgresKnowledge({
        async query(sql,args) {
            calls.push({sql,args});
            return {rowCount:1,rows:[]};
        }
    });

    await knowledge.search(
        'Project review',
        'employee',
        'employee@example.invalid'
    );

    const {sql,args}=calls.at(-1);

    assert.match(sql,/rank\.score > 0/);
    assert.match(sql,/rank\.score DESC/);
    assert.doesNotMatch(sql,/c\.embedding/);
    assert.deepEqual(args[1],['public','employee']);
    assert.equal(args.length,3);
});

test('Slack reader imports ordinary messages using read-only API access', async () => {
    const messages=await readSlackMessages({
        token:'xoxb-fixture-only',
        channel:'C123456789',
        fetchImpl:async (url,options)=>{
            const target=new URL(url);

            assert.equal(target.hostname,'slack.com');
            assert.equal(target.pathname,'/api/conversations.history');
            assert.equal(target.searchParams.get('channel'),'C123456789');
            assert.equal(options.redirect,'error');
            assert.equal(options.method || 'GET','GET');

            return {
                ok:true,
                status:200,
                async json() {
                    return {
                        ok:true,
                        messages:[
                            {
                                type:'message',
                                text:'Project review is Thursday.',
                                ts:'1700000000.000001'
                            },
                            {
                                type:'message',
                                subtype:'channel_join',
                                text:'Joined channel',
                                ts:'1700000000.000002'
                            }
                        ]
                    };
                }
            };
        }
    });

    assert.equal(messages.length,1);
    assert.equal(messages[0].text,'Project review is Thursday.');
    assert.equal(messages[0].sourceKey,'C123456789:1700000000.000001');
});