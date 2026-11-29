<?php

declare(strict_types=1);

namespace App\Models;

use App\Domain\Tenancy\Models\Membership;
use App\Support\ClientAddress;
use App\Support\DeviceName;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens;
    use HasUuids;
    use Notifiable;

    protected $fillable = ['name', 'email', 'phone', 'password', 'locale'];

    protected $hidden = ['password', 'remember_token', 'mfa_secret', 'mfa_confirmed_at', 'mfa_last_step', 'onboarding_draft'];

    protected $appends = ['mfa_enabled', 'email_verified'];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'mfa_secret' => 'encrypted', // never stored readable: a database leak must not leak sign-in codes
            'mfa_confirmed_at' => 'datetime',
            'mfa_last_step' => 'integer',
            'onboarding_draft' => 'array', // 115: the company set-up form as typed so far
        ];
    }

    /** True once the person proved the address is theirs, by the link sent to it. */
    protected function emailVerified(): Attribute
    {
        return Attribute::get(fn () => $this->email_verified_at !== null);
    }

    /** True once the authenticator app is set up and proven: from then on sign-in asks for a code. */
    protected function mfaEnabled(): Attribute
    {
        return Attribute::get(fn () => $this->mfa_confirmed_at !== null);
    }

    /**
     * A new API token for one signed-in session; it expires (config/sanctum.php). It remembers the device and
     * address it was signed in from, for the list of signed-in devices (SessionController).
     */
    public function issueToken(): string
    {
        $new = $this->createToken('web', ['*'], now()->addMinutes((int) config('sanctum.expiration', 720)));
        $request = request();
        $new->accessToken->forceFill([
            'device' => DeviceName::of(ClientAddress::agent($request)),
            'ip_address' => mb_substr(ClientAddress::of($request), 0, 45),
        ])->save();

        return $new->plainTextToken;
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(Membership::class);
    }
}
