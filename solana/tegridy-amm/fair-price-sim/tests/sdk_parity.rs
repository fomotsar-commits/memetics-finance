//! The Jupiter SDK's quotes (`../jupiter-sdk`) against the build that carries the fair price
//! rule, as Jupiter's own test kit checks a DEX (quote = what the program pays out), with the
//! rule ON: the kit itself always loads the deployed build (`tests/fixtures/memetics.so`) and a
//! runtime without SBPF v3, so this file runs its check here instead, on the same accounts the
//! other tests use. Every swap is built from the SDK's own account list and sent through a
//! program, as Jupiter's router sends it, by a trader who is not the tier's keeper.
//!
//! - our pool fair, and 10% stale each way, on both pools (PumpSwap and AMM v4 references),
//!   bands 0 and 0.25%, both directions, three sizes: quote == chain, to the unit;
//! - a CPMM reference (a copy of the BAYLA pool's own account under Raydium CPMM's program): the
//!   same;
//! - the window: the SDK refuses exactly the swaps the program refuses, the room to the unit,
//!   and quotes again in the next leader group.
use std::collections::HashMap;

use fair_price_sim::*;
use jupiter_amm_interface::{Amm, AmmContext, ClockRef, KeyedAccount, QuoteParams, SwapMode, SwapParams};
use memetics_jupiter_sdk::{MemeticsAmm, swap_base_input_data};
use solana_account::Account;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_pubkey::Pubkey;

const SOL: u64 = 1_000_000_000;
const FACTOR: u64 = 1_000_000;
const WINDOW: u64 = 4;
const OUTSIDE_FEE: u64 = 2_500;
const RAYDIUM_CPMM_PROGRAM: &str = "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C";

fn settings(w: &World, p: &Pool, band: u64) -> Settings {
    Settings {
        mode: 1,
        band,
        factor: FACTOR,
        window_slots: WINDOW,
        guard: Some(0),
        reference: Some((OUTSIDE_FEE, w.reference_reserves(p).1)),
    }
}

/// The SDK built and updated as Jupiter does: from the pool account, then exactly the
/// accounts it asks for, at the world's clock.
fn amm(w: &World, p: &Pool) -> Result<MemeticsAmm, String> {
    let clock: Clock = w.svm.get_sysvar();
    let context = AmmContext { clock_ref: ClockRef::from(clock) };
    let keyed = KeyedAccount { key: p.pool, account: w.account(&p.pool), params: None };
    let mut amm = MemeticsAmm::from_keyed_account(&keyed, &context).map_err(|e| e.to_string())?;
    let accounts: HashMap<Pubkey, Account> =
        amm.get_accounts_to_update().iter().map(|k| (*k, w.account(k))).collect();
    let provider: HashMap<Pubkey, &Account> = accounts.iter().map(|(k, a)| (*k, a)).collect();
    amm.update(provider).map_err(|e| e.to_string())?;
    Ok(amm)
}

/// One ExactIn swap of `amount`: the SDK's quote, and what the program paid out when the swap
/// built from the SDK's own accounts ran through a program.
fn quote_and_chain(w: &mut World, p: &Pool, u: &User, side: Side, amount: u64) -> (Result<u64, String>, Result<u64, String>) {
    let (input, output, source, destination) = match side {
        Side::Buy => (p.mint_0, p.mint_1, u.account_0, u.account_1),
        Side::Sell => (p.mint_1, p.mint_0, u.account_1, u.account_0),
    };
    let quote = match amm(w, p) {
        Ok(a) => a
            .quote(&QuoteParams { amount, input_mint: input, output_mint: output, swap_mode: SwapMode::ExactIn, fee_mode: Default::default() })
            .map(|q| q.out_amount)
            .map_err(|e| e.to_string()),
        Err(e) => Err(e),
    };
    // The accounts: the SDK's (it lists the reference only when its last update saw the rule on).
    let a = amm(w, p).expect("update");
    let metas = a
        .get_swap_and_account_metas(&SwapParams {
            swap_mode: SwapMode::ExactIn,
            in_amount: amount,
            out_amount: 0,
            source_mint: input,
            destination_mint: output,
            source_token_account: source,
            destination_token_account: destination,
            token_transfer_authority: u.key,
            user: u.key,
            payer: u.key,
            quote_mint_to_referrer: None,
            jupiter_program_id: &cpi_caller(),
            missing_dynamic_accounts_as_default: false,
        })
        .expect("metas")
        .account_metas;
    assert_eq!(metas.len(), a.get_accounts_len());
    // Through a program, as Jupiter's router calls it.
    let mut accounts = vec![AccountMeta::new_readonly(cp_swap(), false)];
    accounts.extend(metas);
    let ix = Instruction { program_id: cpi_caller(), accounts, data: swap_base_input_data(amount, 0) };
    let before = w.amount(&destination);
    let chain = match w.send(&u.key.clone(), &[ix]) {
        Ok(o) => {
            KEPT.with(|k| k.set(fair_price_kept(&o.logs).is_some()));
            Ok(w.amount(&destination) - before)
        }
        Err(f) => Err(f.err),
    };
    (quote, chain)
}

thread_local! {
    /// Whether the last swap that ran had the rule keep part of it (a FairPriceKept event).
    static KEPT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn assert_parity(label: &str, quote: Result<u64, String>, chain: Result<u64, String>) -> u64 {
    match (&quote, &chain) {
        (Ok(q), Ok(c)) => {
            assert_eq!(q, c, "{label}: quote {q}, chain paid {c}");
            *c
        }
        (Err(q), Err(c)) => {
            println!("{label}: both refuse ({q} / {c})");
            0
        }
        _ => panic!("{label}: quote {quote:?}, chain {chain:?}"),
    }
}

/// The reference's price of token 1 moved `percent` (dearer when positive), by its token-0
/// side, as when traders buy or sell there and our pool has not followed.
fn move_reference(w: &mut World, p: &Pool, percent: i64) {
    let (r0, _) = w.reference_reserves(p);
    let delta = (r0 as i128 * percent as i128 / 100) as i64;
    let a = w.amount(&p.ref_vault_0) as i64 + delta;
    w.set_amount(&p.ref_vault_0, a as u64);
}

fn trader(w: &mut World, p: &Pool) -> User {
    let coin = (20 * SOL as u128 * w.amount(&p.vault_1) as u128 / w.amount(&p.vault_0) as u128) as u64;
    w.user(p, named("jupiter router user"), 20 * SOL, coin)
}

fn coin_for(w: &World, p: &Pool, sol: u64) -> u64 {
    (sol as u128 * w.amount(&p.vault_1) as u128 / w.amount(&p.vault_0) as u128) as u64
}

#[test]
fn the_sdk_quotes_what_the_program_pays_with_the_rule_on() {
    let (mut compared, mut refused, mut bound) = (0, 0, 0);
    for p in [bayla(), big_brain()] {
        for band in [0u64, 2_500] {
            for percent in [0i64, 10, -10] {
                let mut w = World::new(Build::New);
                let s = settings(&w, &p, band);
                w.configure(&p, s);
                move_reference(&mut w, &p, percent);
                let u = trader(&mut w, &p);
                for side in [Side::Buy, Side::Sell] {
                    for sol in [SOL / 200, SOL / 20, SOL / 5] {
                        // A fresh leader group for each swap, so the limit stays out of it.
                        w.warp(WINDOW);
                        let amount = if side == Side::Buy { sol } else { coin_for(&w, &p, sol) };
                        KEPT.with(|k| k.set(false));
                        let (q, c) = quote_and_chain(&mut w, &p, &u, side, amount);
                        let label = format!("{} band {band} ref {percent:+}% {side:?} {amount}", p.name);
                        if assert_parity(&label, q, c) > 0 {
                            compared += 1;
                        } else {
                            refused += 1;
                        }
                        if KEPT.with(|k| k.get()) {
                            bound += 1;
                        }
                    }
                }
            }
        }
    }
    println!("{compared} swaps paid the quote to the unit ({bound} with the rule keeping part), {refused} refused by both");
    // On a pool 10% stale the rule binds one way, at every size and both bands (24); at the
    // snapshot's own prices it also binds on a small BAYLA sell at band 0, where our pool sat
    // 1.04% above PumpSwap's.
    assert!(bound >= 24, "{bound}");
    assert_eq!(compared + refused, 72);
    assert!(compared >= 60, "most of these sizes are within the limit");
}

#[test]
fn a_cpmm_reference_is_read_the_same_way() {
    // A Raydium CPMM pool for BAYLA/SOL: the BAYLA pool's own account (the same program family
    // and layout, fees owed included) owned by CPMM's program, holding its own two vaults.
    let base = bayla();
    let mut w = World::new(Build::New);
    let cpmm_pool = named("a CPMM pool for BAYLA/SOL");
    let (v0, v1) = (named("its WSOL vault"), named("its BAYLA vault"));
    let mut pool_account = w.account(&base.pool);
    pool_account.owner = key(RAYDIUM_CPMM_PROGRAM);
    // PoolState: token_0_vault at 72, token_1_vault at 104 (with the discriminator).
    pool_account.data[72..104].copy_from_slice(v0.as_ref());
    pool_account.data[104..136].copy_from_slice(v1.as_ref());
    w.svm.set_account(cpmm_pool, pool_account).unwrap();
    // Its vaults: copies of ours, ten times deeper, at our price.
    for (k, ours) in [(v0, base.vault_0), (v1, base.vault_1)] {
        let mut a = w.account(&ours);
        let amount = w.amount(&ours) * 10;
        a.data[64..72].copy_from_slice(&amount.to_le_bytes());
        w.svm.set_account(k, a).unwrap();
    }
    let p = Pool { venue: VENUE_RAYDIUM_CPMM, ref_pool: cpmm_pool, ref_vault_0: v0, ref_vault_1: v1, ..base };
    for percent in [0i64, 10, -10] {
        let mut w2 = World::new(Build::New);
        for k in [cpmm_pool, v0, v1] {
            w2.svm.set_account(k, w.account(&k)).unwrap();
        }
        let s = settings(&w2, &p, 0);
        w2.configure(&p, s);
        move_reference(&mut w2, &p, percent);
        let u = trader(&mut w2, &p);
        for side in [Side::Buy, Side::Sell] {
            w2.warp(WINDOW);
            let amount = if side == Side::Buy { SOL / 20 } else { coin_for(&w2, &p, SOL / 20) };
            let (q, c) = quote_and_chain(&mut w2, &p, &u, side, amount);
            let paid = assert_parity(&format!("CPMM ref {percent:+}% {side:?}"), q, c);
            assert!(paid > 0);
        }
    }
}

#[test]
fn the_sdk_refuses_exactly_what_the_limit_refuses() {
    for p in [bayla(), big_brain()] {
        let mut w = World::new(Build::New);
        let s = settings(&w, &p, 0);
        let ceiling = s.reference.unwrap().1;
        w.configure(&p, s);
        let u = trader(&mut w, &p);
        // From the first slot of a leader group.
        let off = w.slot() % WINDOW;
        if off != 0 {
            w.warp(WINDOW - off);
        }
        let (_, r1) = w.reference_reserves(&p);
        let limit = (r1.min(ceiling) as u128 * OUTSIDE_FEE as u128 * FACTOR as u128 / 1_000_000_000_000) as u64;
        // A sell counts what it puts in: fill all but `room`, then one past the room is refused
        // by both, and the room itself passes both.
        let room = coin_for(&w, &p, SOL / 100);
        let (q, c) = quote_and_chain(&mut w, &p, &u, Side::Sell, limit - room);
        assert!(assert_parity(&format!("{} fill", p.name), q, c) > 0);
        let (q, c) = quote_and_chain(&mut w, &p, &u, Side::Sell, room + 1);
        assert!(q.as_ref().unwrap_err().contains("Limit"), "{q:?}");
        assert!(c.as_ref().unwrap_err().contains("Custom(6023)"), "{c:?}");
        let (q, c) = quote_and_chain(&mut w, &p, &u, Side::Sell, room);
        assert!(assert_parity(&format!("{} the room", p.name), q, c) > 0);
        // Full: a buy of the smallest size is refused by both, to the group's last slot.
        w.warp(WINDOW - 1);
        let (q, c) = quote_and_chain(&mut w, &p, &u, Side::Buy, SOL / 1_000);
        assert!(q.is_err() && c.is_err(), "{q:?} {c:?}");
        // The next group: both pass again.
        w.warp(1);
        let (q, c) = quote_and_chain(&mut w, &p, &u, Side::Buy, SOL / 1_000);
        assert!(assert_parity(&format!("{} next group", p.name), q, c) > 0);
    }
}
